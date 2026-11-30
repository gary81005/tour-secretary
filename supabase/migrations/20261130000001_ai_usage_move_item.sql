-- M7 第 2 步：AI 次數紀錄與「移到別天」（ADR 0007「M7 細節」Q2、Q15、Q7）。
-- - ai_usage：每次成功產生 AI 結果記一筆（只記 token 數，不存內容）。使用者只能讀自己的紀錄；
--   寫入用 record_ai_usage，「今天用了幾次」用 ai_usage_today（Asia/Taipei 的午夜重算）。
--   每人每天的上限（20 次）由 Server Action 判斷。
-- - apply_trip_adjustment 新增 move_item；trip_adjustments.previous_items 多記 day_id、position，
--   undo_trip_adjustment 一併還原（舊紀錄沒有這兩個欄位時不動）。
-- - purge_deleted_rows：加上清除 90 天前的 AI 次數紀錄。
-- 錯誤碼：P0002 找不到（或沒有權限）；22023 invalid_plan；40001 資料已變動；P0001 adjustment_not_undoable；
-- 42501 沒有登入。
-- 這個檔案可以重複執行。

-- ---------------------------------------------------------------------------
-- ai_usage：AI 次數紀錄
-- ---------------------------------------------------------------------------

DO $$ BEGIN
  CREATE TYPE public.ai_feature AS ENUM ('import', 'adjustment');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  -- 匯入成新行程時是 null；行程永久刪除後也清成 null，次數照算。
  trip_id uuid REFERENCES public.trips (id) ON DELETE SET NULL,
  feature public.ai_feature NOT NULL,
  model text NOT NULL CHECK (char_length(model) BETWEEN 1 AND 100),
  input_tokens integer NOT NULL CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL CHECK (output_tokens >= 0),
  cache_read_tokens integer NOT NULL DEFAULT 0 CHECK (cache_read_tokens >= 0),
  cache_creation_tokens integer NOT NULL DEFAULT 0 CHECK (cache_creation_tokens >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_usage_user_id_created_at_idx
  ON public.ai_usage (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_usage_trip_id_idx ON public.ai_usage (trip_id);

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ai_usage FROM anon, authenticated;
GRANT SELECT ON public.ai_usage TO authenticated;

DROP POLICY IF EXISTS "ai_usage: users can read their own" ON public.ai_usage;
CREATE POLICY "ai_usage: users can read their own"
  ON public.ai_usage FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- ---------------------------------------------------------------------------
-- ai_usage_today：目前使用者今天（Asia/Taipei）用了幾次。
-- 用呼叫者的權限執行，RLS 只會數到自己的紀錄。
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ai_usage_today()
RETURNS integer
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT count(*)::integer
  FROM public.ai_usage
  WHERE user_id = (SELECT auth.uid())
    AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Taipei') AT TIME ZONE 'Asia/Taipei';
$$;

REVOKE EXECUTE ON FUNCTION public.ai_usage_today() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_usage_today() TO authenticated;

-- ---------------------------------------------------------------------------
-- record_ai_usage：AI 成功產生結果後記一筆，使用者固定是目前登入的人。
-- 有行程時必須是成員（行程在垃圾桶裡也不行）。
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_ai_usage(
  p_trip_id uuid,
  p_feature public.ai_feature,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_cache_read_tokens integer DEFAULT 0,
  p_cache_creation_tokens integer DEFAULT 0
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_trip_id IS NOT NULL AND NOT public.can_access_trip(p_trip_id) THEN
    RAISE EXCEPTION 'trip not found' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.ai_usage (
    user_id, trip_id, feature, model, input_tokens, output_tokens, cache_read_tokens, cache_creation_tokens
  )
  VALUES (
    (SELECT auth.uid()), p_trip_id, p_feature, p_model, p_input_tokens, p_output_tokens,
    coalesce(p_cache_read_tokens, 0), coalesce(p_cache_creation_tokens, 0)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_ai_usage(uuid, public.ai_feature, text, integer, integer, integer, integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_ai_usage(uuid, public.ai_feature, text, integer, integer, integer, integer)
  TO authenticated;

-- ---------------------------------------------------------------------------
-- apply_trip_adjustment：加上 move_item。其餘與 20261117000004 相同，
-- 只有 previous_items 多記 day_id、position。
--
-- p_plan：
-- { "ops": [
--   { "op": "set_time", "item_id", "expected_updated_at", "start_time", "end_time" | null, "time_slot" },
--   { "op": "skip", "item_id", "expected_updated_at" },
--   { "op": "add_item", "day_id", "title", "time_slot", "category", "start_time" | null, "end_time" | null,
--     "replaces_item_id" | null },
--   { "op": "move_item", "item_id", "expected_updated_at", "day_id", "time_slot",
--     "start_time" | null, "end_time" | null }
-- ] }
-- - move_item：移到別天（也可以是同一天的別的時段），排在目標時段的最後。已經完成的項目視為資料已變動；
--   跳過的項目移走後取消跳過（要在那天去）。「只能改今天以後」由 Server Action 檢查。
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.apply_trip_adjustment(p_trip_id uuid, p_plan jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ops jsonb := p_plan -> 'ops';
  v_op jsonb;
  v_item public.items%ROWTYPE;
  v_original public.items%ROWTYPE;
  v_previous jsonb := '[]';
  v_created uuid[] := '{}';
  v_item_id uuid;
  v_day_id uuid;
  v_time_slot public.time_slot;
  v_position integer;
  v_adjustment_id uuid;
BEGIN
  IF NOT public.can_access_trip(p_trip_id) THEN
    RAISE EXCEPTION 'trip not found' USING ERRCODE = 'P0002';
  END IF;
  IF jsonb_typeof(v_ops) IS DISTINCT FROM 'array'
     OR jsonb_array_length(v_ops) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'invalid_plan' USING ERRCODE = '22023';
  END IF;

  -- 鎖住行程：同時套用的調整排隊，也不會和匯入、修改日期交錯。
  PERFORM 1 FROM public.trips WHERE id = p_trip_id FOR UPDATE;

  FOR v_op IN SELECT value FROM jsonb_array_elements(v_ops)
  LOOP
    CASE v_op ->> 'op'
      WHEN 'set_time', 'skip', 'move_item' THEN
        SELECT * INTO v_item
        FROM public.items
        WHERE id = (v_op ->> 'item_id')::uuid AND trip_id = p_trip_id
        FOR UPDATE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'invalid_plan' USING ERRCODE = '22023';
        END IF;
        -- 預覽之後被改過（包括刪除、完成、跳過）就整筆不套用。
        IF v_item.deleted_at IS NOT NULL
           OR v_item.updated_at IS DISTINCT FROM (v_op ->> 'expected_updated_at')::timestamptz THEN
          RAISE EXCEPTION 'items changed' USING ERRCODE = '40001';
        END IF;

        IF NOT v_previous @> jsonb_build_array(jsonb_build_object('item_id', v_item.id)) THEN
          v_previous := v_previous || jsonb_build_array(jsonb_build_object(
            'item_id', v_item.id,
            'day_id', v_item.day_id,
            'position', v_item.position,
            'start_time', v_item.start_time,
            'end_time', v_item.end_time,
            'time_slot', v_item.time_slot,
            'skipped_at', v_item.skipped_at
          ));
        END IF;

        CASE v_op ->> 'op'
          WHEN 'set_time' THEN
            UPDATE public.items
            SET start_time = (v_op ->> 'start_time')::time,
                end_time = (v_op ->> 'end_time')::time,
                time_slot = (v_op ->> 'time_slot')::public.time_slot
            WHERE id = v_item.id;

          WHEN 'skip' THEN
            IF v_item.done_at IS NOT NULL OR v_item.skipped_at IS NOT NULL THEN
              RAISE EXCEPTION 'items changed' USING ERRCODE = '40001';
            END IF;
            UPDATE public.items SET skipped_at = now() WHERE id = v_item.id;

          ELSE -- move_item
            IF v_item.done_at IS NOT NULL THEN
              RAISE EXCEPTION 'items changed' USING ERRCODE = '40001';
            END IF;
            v_day_id := (v_op ->> 'day_id')::uuid;
            v_time_slot := (v_op ->> 'time_slot')::public.time_slot;
            IF NOT EXISTS (SELECT 1 FROM public.days WHERE id = v_day_id AND trip_id = p_trip_id) THEN
              RAISE EXCEPTION 'invalid_plan' USING ERRCODE = '22023';
            END IF;

            SELECT coalesce(max(position) + 1, 0) INTO v_position
            FROM public.items
            WHERE day_id = v_day_id AND time_slot = v_time_slot AND deleted_at IS NULL AND id <> v_item.id;

            UPDATE public.items
            SET day_id = v_day_id,
                time_slot = v_time_slot,
                start_time = (v_op ->> 'start_time')::time,
                end_time = (v_op ->> 'end_time')::time,
                position = v_position,
                skipped_at = NULL
            WHERE id = v_item.id;
        END CASE;

      WHEN 'add_item' THEN
        v_day_id := (v_op ->> 'day_id')::uuid;
        v_time_slot := (v_op ->> 'time_slot')::public.time_slot;
        IF NOT EXISTS (SELECT 1 FROM public.days WHERE id = v_day_id AND trip_id = p_trip_id) THEN
          RAISE EXCEPTION 'invalid_plan' USING ERRCODE = '22023';
        END IF;

        v_original := NULL;
        IF v_op ->> 'replaces_item_id' IS NOT NULL THEN
          SELECT * INTO v_original
          FROM public.items
          WHERE id = (v_op ->> 'replaces_item_id')::uuid AND trip_id = p_trip_id AND deleted_at IS NULL;
          IF NOT FOUND THEN
            RAISE EXCEPTION 'items changed' USING ERRCODE = '40001';
          END IF;
        END IF;

        IF v_original.day_id = v_day_id AND v_original.time_slot = v_time_slot THEN
          UPDATE public.items
          SET position = position + 1
          WHERE day_id = v_day_id AND time_slot = v_time_slot AND deleted_at IS NULL
            AND position > v_original.position;
          v_position := v_original.position + 1;
        ELSE
          SELECT coalesce(max(position) + 1, 0) INTO v_position
          FROM public.items
          WHERE day_id = v_day_id AND time_slot = v_time_slot AND deleted_at IS NULL;
        END IF;

        INSERT INTO public.items (
          trip_id, day_id, title, time_slot, category, start_time, end_time, position, replaces_item_id
        )
        VALUES (
          p_trip_id, v_day_id, btrim(v_op ->> 'title'), v_time_slot,
          (v_op ->> 'category')::public.item_category,
          (v_op ->> 'start_time')::time, (v_op ->> 'end_time')::time,
          v_position, v_original.id
        )
        RETURNING id INTO v_item_id;
        v_created := v_created || v_item_id;

      ELSE
        RAISE EXCEPTION 'invalid_plan' USING ERRCODE = '22023';
    END CASE;
  END LOOP;

  -- 調整時間用取得行程鎖之後的時間，undo 判斷「最近一次」才不會顛倒（和 trip_imports 相同）。
  INSERT INTO public.trip_adjustments (trip_id, created_by, created_at, previous_items, created_item_ids)
  VALUES (p_trip_id, (SELECT auth.uid()), clock_timestamp(), v_previous, v_created)
  RETURNING id INTO v_adjustment_id;
  RETURN v_adjustment_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.apply_trip_adjustment(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_trip_adjustment(uuid, jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- undo_trip_adjustment：加上還原日期與順序。其餘與 20261117000004 相同。
-- 原本的那一天已經被刪除（改起訖日、刪除一天）時不能復原。
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.undo_trip_adjustment(p_adjustment_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_adjustment public.trip_adjustments%ROWTYPE;
BEGIN
  SELECT * INTO v_adjustment FROM public.trip_adjustments WHERE id = p_adjustment_id;
  IF NOT FOUND OR NOT public.can_access_trip(v_adjustment.trip_id) THEN
    RAISE EXCEPTION 'adjustment not found' USING ERRCODE = 'P0002';
  END IF;

  -- 鎖住行程，再確認狀態（避免兩個人同時復原，或復原時有人在調整）。
  PERFORM 1 FROM public.trips t WHERE t.id = v_adjustment.trip_id FOR UPDATE;
  SELECT * INTO v_adjustment FROM public.trip_adjustments WHERE id = p_adjustment_id;
  IF v_adjustment.undone_at IS NOT NULL
     OR v_adjustment.created_at < now() - INTERVAL '7 days'
     OR EXISTS (
       SELECT 1 FROM public.trip_adjustments other
       WHERE other.trip_id = v_adjustment.trip_id AND other.created_at > v_adjustment.created_at
     )
     OR EXISTS (
       SELECT 1 FROM jsonb_to_recordset(v_adjustment.previous_items) AS previous (day_id uuid)
       WHERE previous.day_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.days d WHERE d.id = previous.day_id)
     ) THEN
    RAISE EXCEPTION 'adjustment_not_undoable' USING ERRCODE = 'P0001';
  END IF;

  -- 調整後才被完成的項目，取消跳過時不能和完成同時存在：保留完成，只還原時間。
  UPDATE public.items i
  SET day_id = coalesce(previous.day_id, i.day_id),
      position = coalesce(previous.position, i.position),
      start_time = previous.start_time,
      end_time = previous.end_time,
      time_slot = previous.time_slot,
      skipped_at = CASE WHEN i.done_at IS NULL THEN previous.skipped_at END
  FROM jsonb_to_recordset(v_adjustment.previous_items) AS previous (
    item_id uuid, day_id uuid, position integer, start_time time, end_time time,
    time_slot public.time_slot, skipped_at timestamptz
  )
  WHERE i.id = previous.item_id AND i.trip_id = v_adjustment.trip_id;

  UPDATE public.items SET deleted_at = now()
  WHERE id = ANY (v_adjustment.created_item_ids) AND deleted_at IS NULL;

  UPDATE public.trip_adjustments SET undone_at = now() WHERE id = p_adjustment_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.undo_trip_adjustment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.undo_trip_adjustment(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- purge_deleted_rows：加上清除 90 天前的 AI 次數紀錄。其餘與 20261117000004 相同。
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.purge_deleted_rows()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM public.trips WHERE deleted_at < now() - INTERVAL '30 days';
  DELETE FROM public.items WHERE deleted_at < now() - INTERVAL '30 days';
  DELETE FROM public.stays WHERE deleted_at < now() - INTERVAL '30 days';
  DELETE FROM public.trip_notes WHERE deleted_at < now() - INTERVAL '30 days';
  DELETE FROM public.traveler_constraints WHERE deleted_at < now() - INTERVAL '30 days';
  DELETE FROM public.trip_imports WHERE created_at < now() - INTERVAL '30 days';
  DELETE FROM public.trip_adjustments WHERE created_at < now() - INTERVAL '7 days';
  DELETE FROM public.ai_usage WHERE created_at < now() - INTERVAL '90 days';
  UPDATE public.item_places
  SET lat = NULL, lng = NULL, location_fetched_at = NULL
  WHERE location_fetched_at < now() - INTERVAL '30 days';
  UPDATE public.stays
  SET lat = NULL, lng = NULL, location_fetched_at = NULL
  WHERE location_fetched_at < now() - INTERVAL '30 days';
$$;

REVOKE EXECUTE ON FUNCTION public.purge_deleted_rows() FROM PUBLIC, anon, authenticated;
