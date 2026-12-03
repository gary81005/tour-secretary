-- 調整方案的「移到別天」與復原（M7、ADR 0007「M7 細節」Q7）。
\ir setup/session.psql

:as_owner
SELECT public.create_trip('東北', '2027-03-05', '2027-03-07', 'Asia/Tokyo') AS trip_id \gset
SELECT id AS d1 FROM public.days WHERE trip_id = :'trip_id' AND date = '2027-03-05' \gset
SELECT id AS d2 FROM public.days WHERE trip_id = :'trip_id' AND date = '2027-03-06' \gset
SELECT id AS d3 FROM public.days WHERE trip_id = :'trip_id' AND date = '2027-03-07' \gset
SELECT public.save_item(:'d1', '銀山溫泉', 'morning', 'sightseeing', p_start_time => '09:00', p_end_time => '10:00') AS a \gset
SELECT public.save_item(:'d1', '散步', 'morning', 'sightseeing') AS a2 \gset
SELECT public.save_item(:'d1', '藏王樹冰', 'afternoon', 'sightseeing', p_start_time => '14:00') AS b \gset
SELECT public.save_item(:'d2', '早餐', 'morning', 'meal') AS x \gset
SELECT public.save_item(:'d2', '山寺', 'morning', 'sightseeing') AS y \gset
SELECT token FROM public.trip_invites WHERE trip_id = :'trip_id' \gset
:as_member
SELECT public.join_trip(:'token');

CREATE TEMP VIEW versions AS SELECT id, updated_at FROM public.items;
CREATE TEMP VIEW item_rows AS
  SELECT i.id, d.date || ' ' || i.time_slot || ' #' || i.position || ' '
           || coalesce(to_char(i.start_time, 'HH24:MI'), '-') || '-' || coalesce(to_char(i.end_time, 'HH24:MI'), '-')
           || CASE WHEN i.skipped_at IS NOT NULL THEN ' 跳過' ELSE '' END AS summary
  FROM public.items i JOIN public.days d ON d.id = i.day_id;

-- 移到別天 ------------------------------------------------------------------------------

SELECT summary AS a_before FROM item_rows WHERE id = :'a' \gset
SELECT updated_at AS a_version FROM versions WHERE id = :'a' \gset
SELECT public.apply_trip_adjustment(:'trip_id', jsonb_build_object('ops', jsonb_build_array(
  jsonb_build_object('op', 'move_item', 'item_id', :'a', 'expected_updated_at', :'a_version',
                     'day_id', :'d2', 'time_slot', 'morning', 'start_time', '10:00', 'end_time', '11:30')
))) AS move_a \gset
SELECT tests.is(
  (SELECT summary FROM item_rows WHERE id = :'a'), '2027-03-06 morning #2 10:00-11:30',
  '旅伴可以移到別天：日期、時段、時間一起改，排在該時段最後');
SELECT tests.is(
  (SELECT previous_items -> 0 ->> 'day_id' || ' ' || (previous_items -> 0 ->> 'position')
   FROM public.trip_adjustments WHERE id = :'move_a'),
  :'d1' || ' 0', '記下原本的日期與順序');

SELECT public.undo_trip_adjustment(:'move_a');
SELECT tests.is((SELECT summary FROM item_rows WHERE id = :'a'), :'a_before', '復原：回到原本的日期、時段、時間與順序');
SELECT tests.is(
  (SELECT string_agg(title, ', ' ORDER BY position) FROM public.items
   WHERE day_id = :'d1' AND time_slot = 'morning' AND deleted_at IS NULL),
  '銀山溫泉, 散步', '復原：排回原本的位置');

-- 跳過的項目移走後取消跳過；完成的項目不能移 ----------------------------------------------

UPDATE public.items SET skipped_at = now() WHERE id = :'b';
SELECT summary AS b_before FROM item_rows WHERE id = :'b' \gset
SELECT updated_at AS b_version FROM versions WHERE id = :'b' \gset
SELECT public.apply_trip_adjustment(:'trip_id', jsonb_build_object('ops', jsonb_build_array(
  jsonb_build_object('op', 'move_item', 'item_id', :'b', 'expected_updated_at', :'b_version',
                     'day_id', :'d3', 'time_slot', 'all_day', 'start_time', NULL, 'end_time', NULL)
))) AS move_b \gset
SELECT tests.is(
  (SELECT summary FROM item_rows WHERE id = :'b'), '2027-03-07 all_day #0 ---', '跳過的項目移到別天：取消跳過、時間清空');
:as_owner
SELECT public.undo_trip_adjustment(:'move_b');
SELECT tests.is((SELECT summary FROM item_rows WHERE id = :'b'), :'b_before', '復原：恢復跳過（主辦人也能復原旅伴的調整）');

UPDATE public.items SET skipped_at = NULL, done_at = now() WHERE id = :'b';
SELECT tests.throws(
  format('SELECT public.apply_trip_adjustment(%L, %L)', :'trip_id', jsonb_build_object('ops', jsonb_build_array(
    jsonb_build_object('op', 'move_item', 'item_id', :'b', 'expected_updated_at', (SELECT updated_at FROM versions WHERE id = :'b'),
                       'day_id', :'d3', 'time_slot', 'noon')))),
  '40001', '已經完成的項目不能移');
SELECT tests.throws(
  format('SELECT public.apply_trip_adjustment(%L, %L)', :'trip_id', jsonb_build_object('ops', jsonb_build_array(
    jsonb_build_object('op', 'move_item', 'item_id', :'a', 'expected_updated_at', :'a_version',
                       'day_id', :'d3', 'time_slot', 'noon')))),
  '40001', '預覽後被改過（復原也算）：整筆不套用');

-- 不合法的方案 ----------------------------------------------------------------------------

SELECT public.create_trip('別的行程', '2027-04-01', '2027-04-01', 'Asia/Tokyo') AS other_trip \gset
SELECT id AS other_day FROM public.days WHERE trip_id = :'other_trip' \gset
SELECT tests.throws(
  format('SELECT public.apply_trip_adjustment(%L, %L)', :'trip_id', jsonb_build_object('ops', jsonb_build_array(
    jsonb_build_object('op', 'move_item', 'item_id', :'y', 'expected_updated_at', (SELECT updated_at FROM versions WHERE id = :'y'),
                       'day_id', :'other_day', 'time_slot', 'noon')))),
  '22023', 'invalid_plan', '不能移到別的行程的天');
SELECT tests.throws(
  format('SELECT public.apply_trip_adjustment(%L, %L)', :'trip_id', jsonb_build_object('ops', jsonb_build_array(
    jsonb_build_object('op', 'move_item', 'item_id', :'y', 'expected_updated_at', (SELECT updated_at FROM versions WHERE id = :'y'),
                       'day_id', :'d3', 'time_slot', 'noon', 'start_time', '13:00', 'end_time', '12:00')))),
  '23514', '結束時間早於開始時間');

-- 沒有移到別天的項目：復原時不動日期與順序（保留之後手動的拖拉） ------------------------------

SELECT public.apply_trip_adjustment(:'trip_id', jsonb_build_object('ops', jsonb_build_array(
  jsonb_build_object('op', 'skip', 'item_id', :'x', 'expected_updated_at', (SELECT updated_at FROM versions WHERE id = :'x'))
))) AS skip_x \gset
SELECT tests.is(
  (SELECT (previous_items -> 0) ? 'day_id' OR (previous_items -> 0) ? 'position'
   FROM public.trip_adjustments WHERE id = :'skip_x'),
  false, '沒有移到別天：不記日期與順序');
:as_admin
UPDATE public.items SET day_id = :'d3', position = 3 WHERE id = :'x';
:as_owner
SELECT public.undo_trip_adjustment(:'skip_x');
SELECT tests.is(
  (SELECT summary FROM item_rows WHERE id = :'x'), '2027-03-07 morning #3 ---', '復原：取消跳過，留在之後拖過去的那天');
:as_admin
UPDATE public.items SET deleted_at = now() WHERE id = :'x';
:as_owner

-- 原本的那一天被刪除時不能復原 ---------------------------------------------------------------

SELECT public.apply_trip_adjustment(:'trip_id', jsonb_build_object('ops', jsonb_build_array(
  jsonb_build_object('op', 'move_item', 'item_id', :'y', 'expected_updated_at', (SELECT updated_at FROM versions WHERE id = :'y'),
                     'day_id', :'d3', 'time_slot', 'morning', 'start_time', NULL, 'end_time', NULL)
))) AS move_y \gset
:as_admin
DELETE FROM public.days WHERE id = :'d2';
:as_owner
SELECT tests.throws(
  format('SELECT public.undo_trip_adjustment(%L)', :'move_y'), 'P0001', 'adjustment_not_undoable', '原本的那一天已經刪除：不能復原');
SELECT tests.is((SELECT summary FROM item_rows WHERE id = :'y'), '2027-03-07 morning #0 ---', '不能復原時項目留在移過去的那天');

-- M6 的調整紀錄沒有 day_id、position：復原時不動日期與順序 --------------------------------------

:as_admin
INSERT INTO public.trip_adjustments (trip_id, created_at, previous_items)
VALUES (:'trip_id', clock_timestamp(), jsonb_build_array(jsonb_build_object(
  'item_id', :'a', 'start_time', '08:00', 'end_time', NULL, 'time_slot', 'early_morning', 'skipped_at', NULL)))
RETURNING id AS legacy_id \gset
:as_member
SELECT public.undo_trip_adjustment(:'legacy_id');
SELECT tests.is(
  (SELECT summary FROM item_rows WHERE id = :'a'), '2027-03-05 early_morning #0 08:00--', '舊紀錄：只還原時間與時段');
