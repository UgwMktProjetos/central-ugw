-- 40: Faturamento Diário — líquido da operação do Brasil, em reais, digitado por dia.
-- Soma no "Faturamento R$" do dia junto com o líquido da XPAG (MX$ × cotação), e por isso entra no lucro, nas metas e no caixa.
alter table public.fin_dias add column if not exists fat_brl numeric(14,2);
select count(*) as dias, count(fat_brl) as com_brl from public.fin_dias;
