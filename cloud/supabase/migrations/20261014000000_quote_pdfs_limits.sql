-- PDFs de orçamento: teto de tamanho e permissão para o dono apagar os próprios arquivos.
update storage.buckets set file_size_limit = 5242880 where id = 'quote-pdfs';

create policy "pdf: apagar da própria pasta" on storage.objects
  for delete to authenticated
  using (bucket_id = 'quote-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);
