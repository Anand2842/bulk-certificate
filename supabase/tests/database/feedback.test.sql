BEGIN;
DO $$
DECLARE a uuid := t.person('o@feedback.in'); b uuid := t.person('x@feedback.in'); s uuid := t.person('s@feedback.in'); org uuid; f uuid; low uuid;
BEGIN
  org := t.org(a, 'Feedback Institute'); INSERT INTO public.support_staff (user_id) VALUES (s); PERFORM t.login(a);
  PERFORM t.fails(format('SELECT public.save_feedback(%L, 9, ''Good'')', org), 'PT403');
  UPDATE public.feature_switches SET enabled = true WHERE name = 'feedback';
  f := public.save_feedback(org, 10, ' Our batch took one tea break. '); low := public.save_feedback(org, 4, '');
  PERFORM t.fails(format('SELECT public.save_feedback(%L, 11, '''')', org), '23514');
  -- Someone else can neither write for this organisation, read it, nor allow its words to be used.
  PERFORM t.login(b);
  PERFORM t.fails(format('SELECT public.save_feedback(%L, 9, ''Good'')', org), '42501'); PERFORM t.fails(format('SELECT public.get_feedback(%L)', org), '42501');
  PERFORM t.fails(format('SELECT public.set_testimonial_permission(%L, ''Someone'', ''{website}'', false)', f), '42501'); PERFORM t.fails('SELECT public.support_feedback()', '42501');
  -- Without permission nothing is publishable.
  PERFORM t.login(s); PERFORM t.is((SELECT count(*) FROM jsonb_array_elements(public.support_feedback()) AS e WHERE (e->>'may_publish')::boolean), 0::bigint, 'nothing yet');
  PERFORM t.login(a);
  PERFORM t.fails(format('SELECT public.set_testimonial_permission(%L, ''Asha Verma'', ''{website}'', false)', low), 'PT400');
  PERFORM t.fails(format('SELECT public.set_testimonial_permission(%L, '''', ''{website}'', false)', f), '23514');
  PERFORM t.fails(format('SELECT public.set_testimonial_permission(%L, ''Asha Verma'', ''{billboard}'', false)', f), '23514');
  PERFORM public.set_testimonial_permission(f, 'Asha Verma, Principal', '{website,linkedin}', false);
  PERFORM t.is(public.get_feedback(org)->'permitted'->0->>'words', 'Our batch took one tea break.', 'their exact words');
  PERFORM t.login(s); PERFORM t.is((SELECT e->'permission'->>'places' FROM jsonb_array_elements(public.support_feedback()) AS e WHERE e->>'id' = f::text), '["website", "linkedin"]', 'only the places they chose');
  -- It ends by itself after six months, and at once when withdrawn, even with the feature off.
  UPDATE public.issuer_feedback SET permitted_at = now() - interval '7 months' WHERE id = f;
  PERFORM t.is((SELECT e->>'permission' FROM jsonb_array_elements(public.support_feedback()) AS e WHERE e->>'id' = f::text), NULL::text, 'ended');
  UPDATE public.issuer_feedback SET permitted_at = now() WHERE id = f; UPDATE public.feature_switches SET enabled = false WHERE name = 'feedback';
  PERFORM t.login(a); PERFORM public.set_testimonial_permission(f, NULL, '{}', NULL);
  PERFORM t.is(public.get_feedback(org)->>'permitted', '[]', 'withdrawn');
  PERFORM t.login(s); PERFORM t.is((SELECT (e->>'may_publish')::boolean FROM jsonb_array_elements(public.support_feedback()) AS e WHERE e->>'id' = f::text), false, 'and support sees that');
  PERFORM t.is((SELECT string_agg(e->>'score', ',') FROM jsonb_array_elements(public.support_feedback()) AS e WHERE (e->>'ended')::boolean), '10', 'and is told to take it down');
  -- Closing the account deletes it, and leaves other customers' feedback alone.
  INSERT INTO public.issuer_feedback (organization_id, user_id, score) VALUES (t.org(b, 'Other Institute'), b, 7);
  PERFORM public.support_close_account(org, 'Asked by owner', gen_random_uuid());
  PERFORM t.is((SELECT string_agg(score::text, ',') FROM public.issuer_feedback), '7', 'only the other customer is left');
END $$;
ROLLBACK;
