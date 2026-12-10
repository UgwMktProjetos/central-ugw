-- 56: Frota de Aparelhos — só conta WhatsApp Business (10/12/2026).
-- O WhatsApp comum não é usado. O Galaxy A10 tem 2 contas Business (principal + perfil de trabalho),
-- mas aparecia com 3 porque o perfil "Comum" entrava na contagem.
-- • Apaga os perfis de WhatsApp comum de todos os aparelhos (os chips continuam na Central).
-- • A10: limite de 2 perfis e observação corrigida.
-- A tela também ignora perfis de WhatsApp comum, mesmo que a rotina do Mac mande de novo.
-- Pode rodar de novo sem problema.

delete from public.aparelho_perfis where app = 'comum';

update public.aparelhos
   set limite_perfis = 2,
       observacoes = 'Principal (Business) + perfil de trabalho (Business). O WhatsApp comum não é usado. Lento com os 2 abertos.',
       updated_at = now()
 where codigo = 'A10';

-- conferência: perfis por aparelho (deve dar A10 = 2)
select a.codigo, a.modelo, count(p.id) as perfis_business, a.limite_perfis
  from public.aparelhos a left join public.aparelho_perfis p on p.aparelho_id = a.id
 group by a.id order by a.ordem;
