-- the enrolment triggers, made once their functions are loaded
create trigger t_enrolment_new_cycle after insert or update of enrolled_on on public.nex_enrolments for each row execute function public.nex_enrolment_new_cycle();
create trigger t_close_cycle_on_docs after insert or update of stage on public.nex_enrolments for each row execute function public.nex_close_cycle_on_docs();
