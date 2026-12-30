# Política de privacidade do PrintHub

Última atualização: 30 de dezembro de 2026.

O PrintHub é um app para calcular custo de impressão 3D, montar orçamentos e acompanhar impressoras.
Esta página explica quais dados o app guarda, para quê e como apagar tudo.

Contato do responsável: **pa3dprint0@gmail.com**

## O que o app guarda

| Dado | Para quê | Onde fica |
| --- | --- | --- |
| E-mail e senha (ou nome e e-mail da conta Google, se você entrar com o Google) | Entrar na sua conta em mais de um aparelho | Supabase (serviço de banco de dados e login) |
| O que você cadastra: orçamentos, clientes (nome e o que você escrever deles), impressoras, filamentos, estoque, custos e configurações | Mostrar e sincronizar seus dados entre celular e computador | No aparelho e no Supabase, na sua conta |
| Arquivos: PDFs de orçamento, arquivos fatiados (3MF, G-code), fotos das câmeras das impressoras | Gerar e compartilhar orçamentos e acompanhar impressões | Supabase Storage, numa pasta só da sua conta |
| Relatos de problema (o texto que você escreve e, se você deixar marcado, versão do app, sistema, tela aberta e os últimos erros do app, já sem e-mails, senhas e chaves) | Corrigir erros | Supabase; o responsável recebe um aviso pelo ntfy |
| Palavras da busca de preço de filamento e da comparação de preços de peças | Buscar preços | Enviadas ao Mercado Livre, à Shopee e à Amazon só no momento da busca |
| Avisos das impressoras e da IA de falhas (nome da impressora e, no alerta de falha, uma foto da câmera) | Avisar você no celular | Servidor ntfy que você escolher em Config → Notificações (o padrão é o ntfy.sh) |

O app não mostra anúncios, não vende dados e não usa rastreamento de publicidade.

O apoio por Pix é opcional e acontece no app do seu banco: o PrintHub não recebe nem guarda dados de pagamento.

## Quem pode ver

- Só você vê os dados da sua conta. O banco recusa leitura e escrita de qualquer outra conta.
- O PDF de orçamento que você compartilha abre para quem tiver o link (o link tem um código aleatório).
- O responsável pelo app só lê os relatos de problema que você manda.

## Segurança

A comunicação com o Supabase usa HTTPS. A versão no navegador fica hospedada no GitHub Pages, que, como qualquer servidor de site, recebe o endereço IP de quem abre a página. A única conexão sem criptografia é a da câmera da impressora na sua rede local, quando a impressora só oferece HTTP.

## Como apagar sua conta e seus dados

**No app:** Configurações → Conta e privacidade → Excluir minha conta. Digite EXCLUIR para confirmar.
Isso apaga na hora a conta, todos os registros e todos os arquivos dela. Não dá para desfazer.

**Sem o app:** mande um e-mail para **pa3dprint0@gmail.com** com o assunto "Excluir conta PrintHub", a partir do e-mail da conta.
A exclusão é feita em até 30 dias e você recebe a confirmação por e-mail.

Cópias de segurança automáticas do Supabase podem guardar os dados por mais alguns dias até serem substituídas.

## Crianças

O PrintHub não é feito para menores de 13 anos.

## Mudanças

Quando esta política mudar, a data no topo muda junto.
