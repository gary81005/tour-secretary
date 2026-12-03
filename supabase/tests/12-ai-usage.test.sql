-- AI 次數紀錄（M7、ADR 0007「M7 細節」Q2、Q15）：呼叫前預留，成功後完成，失敗時刪掉。
\ir setup/session.psql

:as_owner
SELECT public.create_trip('東北', '2027-03-05', '2027-03-06', 'Asia/Tokyo') AS trip_id \gset

SELECT tests.is(public.ai_usage_today(), 0, '還沒用過：0 次');
SELECT usage_id AS u1, remaining AS r1 FROM public.reserve_ai_usage(:'trip_id', 'adjustment', 20) \gset
SELECT tests.is(:r1, 19, '預留：回傳之後還剩幾次');
SELECT tests.is(public.ai_usage_today(), 1, '進行中的預留算在今天的次數裡');
SELECT tests.is((SELECT count(*)::int FROM public.ai_usage), 0, '讀不到預留（id 只有伺服器知道）');
SELECT public.complete_ai_usage(:'u1', 'claude-opus-5-5', 1200, 300, 800, 0);
SELECT usage_id AS u2 FROM public.reserve_ai_usage(NULL, 'import', 20) \gset
SELECT public.complete_ai_usage(:'u2', 'claude-opus-5-5', 5000, 2000);
SELECT tests.is(public.ai_usage_today(), 2, '完成兩筆（匯入成新行程時沒有行程）：2 次');
SELECT tests.is(
  (SELECT string_agg(feature || ' ' || coalesce(trip_id::text, '-') || ' ' || model || ' ' || input_tokens || '/'
                       || output_tokens || '/' || cache_read_tokens || '/' || cache_creation_tokens, ', '
                     ORDER BY created_at, feature)
   FROM public.ai_usage),
  'adjustment ' || :'trip_id' || ' claude-opus-5-5 1200/300/800/0, import - claude-opus-5-5 5000/2000/0/0',
  '使用者能讀自己完成的紀錄');
SELECT tests.throws(
  format('SELECT public.complete_ai_usage(%L, %L, 1, 1)', :'u1', 'claude-opus-5-5'), 'P0002', '不能重複完成');

-- 失敗時刪掉預留 -----------------------------------------------------------------------------

SELECT usage_id AS u3 FROM public.reserve_ai_usage(:'trip_id', 'adjustment', 20) \gset
SELECT public.release_ai_usage(:'u3');
SELECT tests.is(public.ai_usage_today(), 2, '失敗：刪掉預留，不算次數');
SELECT public.release_ai_usage(:'u1');
SELECT tests.is(public.ai_usage_today(), 2, '完成的紀錄刪不掉');

-- 上限 ---------------------------------------------------------------------------------------

SELECT usage_id AS u4, remaining AS r4 FROM public.reserve_ai_usage(:'trip_id', 'adjustment', 3) \gset
SELECT tests.is(:r4, 0, '用到上限：剩 0 次');
SELECT tests.throws(
  format('SELECT * FROM public.reserve_ai_usage(%L, %L, 3)', :'trip_id', 'adjustment'),
  'P0001', 'ai_quota_exceeded', '進行中的預留也占名額：同時送出不會超過上限');

:as_admin
UPDATE public.ai_usage SET created_at = now() - INTERVAL '11 minutes' WHERE id = :'u4';
:as_owner
SELECT tests.is(public.ai_usage_today(), 2, '伺服器中斷留下的預留：10 分鐘後不再計入');
SELECT tests.throws(
  format('SELECT public.complete_ai_usage(%L, %L, 1, 1)', :'u4', NULL),
  '23514', '完成時一定要有模型');
:as_admin
DELETE FROM public.ai_usage WHERE id = :'u4';

-- 只算自己的 ---------------------------------------------------------------------------------

:as_member
SELECT tests.is(public.ai_usage_today(), 0, '別人的次數不算在自己頭上');
SELECT tests.is((SELECT count(*)::int FROM public.ai_usage), 0, '讀不到別人的紀錄');
SELECT tests.throws(
  format('SELECT * FROM public.reserve_ai_usage(%L, %L, 20)', :'trip_id', 'adjustment'),
  'P0002', '不是成員的行程不能預留');
SELECT tests.throws(
  format('SELECT public.complete_ai_usage(%L, %L, 1, 1)', :'u2', 'x'), 'P0002', '不能完成別人的預留');
SELECT tests.throws(
  format($$INSERT INTO public.ai_usage (user_id, feature, model, input_tokens, output_tokens)
           VALUES (%L, 'import', 'x', 1, 1)$$, tests.user_id('member')),
  '42501', '不能直接寫紀錄');
:as_owner
SELECT tests.throws('DELETE FROM public.ai_usage', '42501', '不能刪自己的紀錄（重設次數）');
SELECT usage_id AS u5 FROM public.reserve_ai_usage(:'trip_id', 'adjustment', 20) \gset
SELECT tests.throws(
  format('SELECT public.complete_ai_usage(%L, %L, -1, 1)', :'u5', 'claude-opus-5-5'),
  '23514', 'token 數不能是負的');
SELECT public.release_ai_usage(:'u5');
UPDATE public.trips SET deleted_at = now() WHERE id = :'trip_id';
SELECT tests.throws(
  format('SELECT * FROM public.reserve_ai_usage(%L, %L, 20)', :'trip_id', 'adjustment'),
  'P0002', '垃圾桶裡的行程不能預留');
UPDATE public.trips SET deleted_at = NULL WHERE id = :'trip_id';

:as_anon
SELECT tests.throws('SELECT public.ai_usage_today()', '42501', 'anon 不能查次數');
SELECT tests.throws('SELECT * FROM public.reserve_ai_usage(NULL, ''import'', 20)', '42501', 'anon 不能預留');
SELECT tests.throws('SELECT count(*) FROM public.ai_usage', '42501', 'anon 讀不到紀錄');

-- Asia/Taipei 的午夜重算 ---------------------------------------------------------------------

:as_admin
CREATE TEMP TABLE taipei AS
  SELECT date_trunc('day', now() AT TIME ZONE 'Asia/Taipei') AT TIME ZONE 'Asia/Taipei' AS midnight;
UPDATE public.ai_usage SET created_at = (SELECT midnight FROM taipei) - INTERVAL '1 second'
WHERE feature = 'import';
INSERT INTO public.ai_usage (user_id, feature, model, input_tokens, output_tokens, created_at, completed_at)
SELECT tests.user_id('owner'), 'import', 'claude-opus-5-5', 1, 1, midnight, midnight FROM taipei;
:as_owner
SELECT tests.is(public.ai_usage_today(), 2, '台北午夜之前的不算，午夜整點開始算今天');

-- 行程永久刪除與 90 天清理 ---------------------------------------------------------------------

:as_admin
DELETE FROM public.trips WHERE id = :'trip_id';
SELECT tests.is(
  (SELECT count(*)::int FROM public.ai_usage WHERE trip_id IS NULL), 3, '行程永久刪除：紀錄留著，只清掉行程');
UPDATE public.ai_usage SET created_at = now() - INTERVAL '91 days' WHERE input_tokens = 1200;
UPDATE public.ai_usage SET created_at = now() - INTERVAL '89 days' WHERE input_tokens = 5000;
SELECT public.purge_deleted_rows();
SELECT tests.is(
  (SELECT string_agg(input_tokens::text, ', ' ORDER BY input_tokens) FROM public.ai_usage), '1, 5000',
  '清理：90 天前的紀錄刪除');
