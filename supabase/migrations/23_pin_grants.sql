-- Явные гранты для функций закрепа (на случай если потерялись)
grant execute on function public.pin_message(uuid, text, text, text) to authenticated;
grant execute on function public.unpin_message(uuid) to authenticated;
grant execute on function public.get_pinned_messages(uuid) to authenticated;
