-- FT3: o histórico de impressões guarda o id do trabalho na impressora e quanto da impressão foi feito.

-- Id do trabalho no Moonraker (job_id). Nulo quando a impressora não tem id de trabalho (AD5X) e nas linhas antigas.
alter table public.print_history add column external_id text;

-- Quanto da impressão foi feito (0 a 1) quando o fim não foi "concluída". Só é preenchido quando o fim é confiável.
alter table public.print_history add column progress real
  check (progress is null or (progress >= 0 and progress <= 1));

-- O mesmo trabalho nunca é gravado duas vezes. Nulos não colidem, então as linhas antigas e as da AD5X seguem como estão.
create unique index print_history_owner_printer_external
  on public.print_history (owner_id, printer_id, external_id);
