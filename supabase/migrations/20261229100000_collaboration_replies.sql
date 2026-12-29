-- Private, bounded questions and answers. A reviewer initiates each exchange.
alter table public.collaboration_inquiries
  add column discussion jsonb not null default '[]'::jsonb,
  add constraint collaboration_discussion_size check (
    jsonb_typeof(discussion)='array' and jsonb_array_length(discussion)<=12 and
    (status<>'awaiting_reply' or jsonb_array_length(discussion)<12)
  );

create function public.rp_collaboration_answer(p_actor uuid, p_data jsonb)
returns text language plpgsql security invoker set search_path='' as $$
declare
  item public.collaboration_inquiries%rowtype;
  answer_ text:=btrim(p_data->>'answer');
  answered timestamptz;
begin
  if answer_ is null or char_length(answer_) not between 1 and 1200 then return 'invalid'; end if;
  select * into item from public.collaboration_inquiries
    where id=(p_data->>'id')::uuid and user_id=p_actor for update;
  if not found then return 'unavailable'; end if;
  if item.status<>'awaiting_reply' or nullif(btrim(item.reply),'') is null
     or item.updated_at is distinct from (p_data->>'updated_at')::timestamptz then return 'stale'; end if;
  answered:=clock_timestamp();
  update public.collaboration_inquiries
    set discussion=discussion||jsonb_build_array(jsonb_build_object(
      'question',item.reply,'answer',answer_,'answered_at',answered)),
      reply=null,status='in_discussion',updated_at=answered
    where id=item.id;
  insert into public.rp_collaboration_events(inquiry,actor,action,status,list_publicly,marketing_opt_in,listed)
    values(item.id,p_actor,'answer','in_discussion',item.list_publicly,item.marketing_opt_in,item.listed);
  return 'ok';
end $$;
revoke all on function public.rp_collaboration_answer(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.rp_collaboration_answer(uuid,jsonb) to service_role;
