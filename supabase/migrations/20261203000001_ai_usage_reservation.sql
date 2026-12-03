-- M7 收尾的 review 修正（ADR 0007「M7 細節」Q3、Q15；ADR 0009）。
-- - AI 次數改成呼叫前預留：reserve_ai_usage 在同一個人的鎖裡數今天的次數並先記一筆，
--   成功後 complete_ai_usage 補上模型與 token 數，失敗時 release_ai_usage 刪掉（失敗不算次數）。
--   原本「呼叫前檢查、成功後才記」在同時送出好幾個請求時沒有上限。取代 record_ai_usage。
--   伺服器中斷而沒有完成或刪掉的預留，10 分鐘後不再計入（一次呼叫最長約 5 分鐘）。
-- - 使用者只讀得到完成的紀錄：預留的 id 只有伺服器知道，使用者無法自己刪掉預留來繞過上限。
-- - apply_trip_adjustment：previous_items 只有「移到別天」的項目記 day_id、position，
--   復原時其他項目不會被搬回調整當下的日期與順序（蓋掉之後手動的拖拉）。
-- 錯誤碼：P0001 ai_quota_exceeded；P0002 找不到（或沒有權限）；42501 沒有登入；
-- 其餘與 20261130000001 相同。
-- 這個檔案可以重複執行。

-- ---------------------------------------------------------------------------
-- ai_usage：預留的紀錄沒有模型與 token 數，completed_at 是 null。
-- 既有的紀錄都是完成的（新增欄位時以 now() 補上，再拿掉預設值）。
-- ---------------------------------------------------------------------------

ALTER TABLE public.ai_usage ADD COLUMN IF NOT EXISTS completed_at timestamptz DEFAULT now();
ALTER TABLE public.ai_usage ALTER COLUMN completed_at DROP DEFAULT;
ALTER TABLE public.ai_usage ALTER COLUMN model DROP NOT NULL;
ALTER TABLE public.ai_usage ALTER COLUMN input_tokens SET DEFAULT 0;
ALTER TABLE public.ai_usage ALTER COLUMN output_tokens SET DEFAULT 0;

DO $$ BEGIN
  ALTER TABLE public.ai_usage
    ADD CONSTRAINT ai_usage_completed_model_check CHECK (completed_at IS NULL OR model IS NOT NULL);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DROP POLICY IF EXISTS "ai_usage: users can read their own" ON public.ai_usage;
CREATE POLICY "ai_usage: users can read their own"
  ON public.ai_usage FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND completed_at IS NOT NULL);

DROP FUNCTION IF EXISTS public.record_ai_usage(uuid, public.ai_feature, text, integer, integer, integer, integer);

-- ---------------------------------------------------------------------------
-- ai_usage_today：目前使用者今天（Asia/Taipei）用了幾次，包括還在進行中的預留。
-- RLS 看不到預留，所以改用定義者的權限執行，只數自己的。
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.ai_usage_today()
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT count(*)::integer
  FROM public.ai_usage
  WHERE user_id = (SELECT auth.uid())
    AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Taipei') AT TIME ZONE 'Asia/Taipei'
    AND (completed_at IS NOT NULL OR created_at > now() - INTERVAL '10 minutes');
$$;

REVOKE EXECUTE ON FUNCTION public.ai_usage_today() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_usage_today() TO authenticated;

-- ---------------------------------------------------------------------------
-- reserve_ai_usage：呼叫 AI 之前預留一次。今天用完時拋出 ai_quota_exceeded。
-- 同一個人的預留用 advisory lock 排隊：數次數到寫入之間，別的請求插不進來。
-- 上限由 Server Action 傳入（lib/ai/quota.ts）；使用者自己呼叫只會用掉自己的次數。
-- 有行程時必須是成員（行程在垃圾桶裡也不行）。回傳預留的 id 與之後還剩幾次。
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.reserve_ai_usage(
  p_trip_id uuid,
  p_feature public.ai_feature,
  p_daily_limit integer
)
RETURNS TABLE (usage_id uuid, remaining integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_used integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  IF p_trip_id IS NOT NULL AND NOT public.can_access_trip(p_trip_id) THEN
    RAISE EXCEPTION 'trip not found' USING ERRCODE = 'P0002';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('ai_usage:' || v_user_id::text, 0));
  v_used := public.ai_usage_today();
  IF v_used >= p_daily_limit THEN
    RAISE EXCEPTION 'ai_quota_exceeded' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.ai_usage (user_id, trip_id, feature)
  VALUES (v_user_id, p_trip_id, p_feature)
  RETURNING id INTO usage_id;
  remaining := p_daily_limit - v_used - 1;
  RETURN NEXT;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reserve_ai_usage(uuid, public.ai_feature, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_ai_usage(uuid, public.ai_feature, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- complete_ai_usage：AI 成功產生結果，補上實際的模型與 token 數。
-- 只能完成自己還沒完成的預留。
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.complete_ai_usage(
  p_usage_id uuid,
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
  UPDATE public.ai_usage
  SET model = p_model,
      input_tokens = p_input_tokens,
      output_tokens = p_output_tokens,
      cache_read_tokens = coalesce(p_cache_read_tokens, 0),
      cache_creation_tokens = coalesce(p_cache_creation_tokens, 0),
      completed_at = now()
  WHERE id = p_usage_id AND user_id = (SELECT auth.uid()) AND completed_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'usage not found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.complete_ai_usage(uuid, text, integer, integer, integer, integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_ai_usage(uuid, text, integer, integer, integer, integer)
  TO authenticated;

-- ---------------------------------------------------------------------------
-- release_ai_usage：AI 失敗，刪掉預留（不算次數）。完成的紀錄刪不掉。
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.release_ai_usage(p_usage_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM public.ai_usage
  WHERE id = p_usage_id AND user_id = (SELECT auth.uid()) AND completed_at IS NULL;
$$;

REVOKE EXECUTE ON FUNCTION public.release_ai_usage(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_ai_usage(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- apply_trip_adjustment：與 20261130000001 相同，只有最後寫入 previous_items 前，
-- 拿掉沒有「移到別天」的項目的 day_id、position（undo 遇到 null 時不動日期與順序）。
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
--   跳過的項目移走後取消跳過。「只能改今天以後」在產生 AI 方案時檢查（lib/trip/ai-adjustment.ts），
--   這裡不檢查：旅伴本來就能手動修改任何一天。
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
  v_moved uuid[] := '{}';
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
            v_moved := v_moved || v_item.id;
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

  -- 只有移到別天的項目，復原時要搬回原本的日期與順序；其他項目保留之後手動的拖拉。
  SELECT coalesce(jsonb_agg(
           CASE WHEN (previous ->> 'item_id')::uuid = ANY (v_moved) THEN previous
                ELSE previous - 'day_id' - 'position' END), '[]')
  INTO v_previous
  FROM jsonb_array_elements(v_previous) AS element (previous);

  -- 調整時間用取得行程鎖之後的時間，undo 判斷「最近一次」才不會顛倒（和 trip_imports 相同）。
  INSERT INTO public.trip_adjustments (trip_id, created_by, created_at, previous_items, created_item_ids)
  VALUES (p_trip_id, (SELECT auth.uid()), clock_timestamp(), v_previous, v_created)
  RETURNING id INTO v_adjustment_id;
  RETURN v_adjustment_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.apply_trip_adjustment(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_trip_adjustment(uuid, jsonb) TO authenticated;
