-- 58: Copiloto de Anúncios — tira as permissões padrão do Supabase que as telas não usam.
-- O Supabase dá à anon e à authenticated permissões em toda tabela nova do schema public (TRUNCATE, TRIGGER,
-- REFERENCES etc.). O RLS do 57 já impede ler e escrever, mas TRUNCATE não passa pelo RLS, então sai daqui.
-- Fica só o que a Central usa: quem está logado LÊ as tabelas (a política is_finance() decide quem vê),
-- muda as Regras (cop_config) e liga ou desliga uma conta (cop_contas.usar). A função copiloto-sync grava com a service_role.
do $$
declare t text;
begin
  foreach t in array array['cop_contas','cop_campanhas','cop_conjuntos','cop_anuncios','cop_gasto','cop_vendas','cop_orcamentos_log','cop_config','cop_sync'] loop
    execute format('revoke all on public.%I from anon', t);
    execute format('revoke all on public.%I from authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
grant update on public.cop_config to authenticated;
grant update (usar) on public.cop_contas to authenticated;
