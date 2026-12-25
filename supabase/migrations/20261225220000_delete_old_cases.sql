-- Reports, moderation decisions and support messages are deleted two years after the case ended, as the
-- privacy policy says. Refund requests belong to the accounts and are kept for five years after the year
-- they were made. Open cases, and the history of members who are banned or muted, are kept.
-- Run every night by /api/cron/retention, which first removes the evidence pictures of the reports.

CREATE OR REPLACE FUNCTION public.has_active_restriction(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_restrictions
    WHERE user_id = p_user_id AND revoked_at IS NULL AND (ends_at IS NULL OR ends_at > now())
  );
$$;

CREATE OR REPLACE FUNCTION public.expired_community_reports()
RETURNS TABLE (id uuid, reporter_id uuid, attachments jsonb)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT report.id, report.reporter_id, report.attachments
  FROM public.community_reports AS report
  WHERE report.status IN ('action_taken', 'closed')
    AND NOT public.has_active_restriction(report.reported_user_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.community_report_appeals AS appeal
      WHERE appeal.report_id = report.id AND appeal.status = 'pending'
    )
    AND greatest(
      report.created_at,
      (SELECT max(history.created_at) FROM public.community_report_history AS history WHERE history.report_id = report.id),
      (SELECT max(action.created_at) FROM public.community_moderation_actions AS action WHERE action.report_id = report.id),
      (SELECT max(greatest(appeal.created_at, appeal.reviewed_at)) FROM public.community_report_appeals AS appeal WHERE appeal.report_id = report.id)
    ) < now() - interval '2 years'
  ORDER BY report.created_at, report.id
  LIMIT 200;
$$;

CREATE OR REPLACE FUNCTION public.delete_expired_records(p_report_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  cutoff constant timestamptz := now() - interval '2 years';
  expired_ids uuid[];
  removed integer;
  result jsonb := '{}'::jsonb;
BEGIN
  -- Only reports whose pictures are gone, and that are still expired.
  SELECT coalesce(array_agg(expired.id), '{}') INTO expired_ids
  FROM public.expired_community_reports() AS expired
  WHERE expired.id = ANY (p_report_ids);
  DELETE FROM public.community_moderation_actions WHERE report_id = ANY (expired_ids);
  DELETE FROM public.community_report_history WHERE report_id = ANY (expired_ids);
  DELETE FROM public.community_reports WHERE id = ANY (expired_ids);
  GET DIAGNOSTICS removed = ROW_COUNT;
  result := result || jsonb_build_object('reports', removed);

  -- Decisions that don't come from a report.
  DELETE FROM public.community_moderation_actions AS action
  WHERE action.report_id IS NULL
    AND action.created_at < cutoff
    AND NOT public.has_active_restriction(action.user_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.community_report_appeals AS appeal
      WHERE appeal.action_id = action.id
        AND (appeal.status = 'pending' OR greatest(appeal.created_at, appeal.reviewed_at) >= cutoff)
    );
  GET DIAGNOSTICS removed = ROW_COUNT;
  result := result || jsonb_build_object('decisions', removed);

  DELETE FROM public.ban_appeals AS appeal
  WHERE appeal.status IN ('granted', 'dismissed')
    AND appeal.updated_at < cutoff
    AND NOT public.has_active_restriction(appeal.user_id);
  GET DIAGNOSTICS removed = ROW_COUNT;
  result := result || jsonb_build_object('ban_appeals', removed);

  DELETE FROM public.user_restrictions WHERE least(revoked_at, ends_at) < cutoff;
  GET DIAGNOSTICS removed = ROW_COUNT;
  result := result || jsonb_build_object('restrictions', removed);

  DELETE FROM public.brewery_review_reports
  WHERE status IN ('action_taken', 'closed') AND coalesce(reviewed_at, created_at) < cutoff;
  GET DIAGNOSTICS removed = ROW_COUNT;
  result := result || jsonb_build_object('review_reports', removed);

  DELETE FROM public.feedback AS entry
  WHERE CASE WHEN entry.category = 'refund_request'
    THEN entry.created_at < date_trunc('year', now()) - interval '5 years'
    ELSE greatest(entry.created_at, (
      SELECT max(message.created_at)
      FROM public.feedback_messages AS message
      JOIN public.feedback_conversations AS conversation ON conversation.id = message.conversation_id
      WHERE conversation.feedback_id = entry.id
    )) < cutoff
  END;
  GET DIAGNOSTICS removed = ROW_COUNT;
  result := result || jsonb_build_object('support', removed);

  -- The staff log repeats the same decisions.
  DELETE FROM public.admin_audit_log
  WHERE created_at < cutoff
    AND split_part(action, '.', 1) IN ('user', 'community_report', 'feedback', 'brewery');
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN result || jsonb_build_object('staff_log', removed);
END;
$$;

REVOKE ALL ON FUNCTION public.has_active_restriction(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.expired_community_reports() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_expired_records(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_active_restriction(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.expired_community_reports() TO service_role;
GRANT EXECUTE ON FUNCTION public.delete_expired_records(uuid[]) TO service_role;

NOTIFY pgrst, 'reload schema';
