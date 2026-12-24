-- Revisão de segurança antes das lojas.
-- 1) Feedback: o app manda tudo pela Edge Function `feedback` (que usa a service role e limita 5 relatos
--    a cada 10 min). A policy de insert direto deixava burlar esse limite pela API REST.
drop policy if exists "feedback: dono insere" on public.feedback;
revoke all on public.feedback from authenticated;
