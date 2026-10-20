# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(React + Vite, empacotado com Tauri no Windows e Capacitor no Android. A linguagem visual é uma só, não muda por sistema.)

## Users
Uma pessoa só: o Pedro, que vende impressões 3D sob encomenda e por marketplaces. Usa o app tanto no celular, do lado das impressoras, quanto no PC, montando orçamentos e configurando com calma. Clientes nunca abrem o app; só recebem o orçamento em PDF ou pelo WhatsApp, com a marca "PrintHub 3D".

## Product Purpose
Saber quanto cobrar por uma peça e acompanhar o que acontece depois: orçamento com custo real (filamento, energia, desgaste, mão de obra, falhas, taxas do canal), projetos com peças, estoque de rolos de filamento e o estado das duas impressoras, com uma IA que avisa e pausa em caso de falha. Sucesso é responder a um cliente com um preço confiável em segundos e não ser pego de surpresa por falta de filamento ou impressão perdida.

## Positioning
Feito para duas impressoras específicas (Elegoo Neptune 4 Pro e Flashforge AD5X) e para o jeito de trabalhar de uma pessoa. O preço sai da composição real do custo, e não de uma margem chutada, e funciona offline, sincronizando depois.

## Operating Context
- Oficina com as impressoras; celular na mão, às vezes com pressa.
- PC com Windows para orçar, fatiar arquivos (.gcode, .3mf, .gx, .stl) e configurar.
- Canais de venda: venda direta, Mercado Livre e Shopee, cada um com comissão e taxa fixa.
- Locais de estoque: Casa A, Casa B e Em trânsito.
- Agente local (Node) que conversa com as impressoras e roda a IA de falhas; notificações via ntfy.

## Capabilities and Constraints
- Interface toda em pt-BR; valores em R$, pesos em gramas, tempos no formato 4h20.
- Precisa funcionar offline (IndexedDB/Dexie) e sincronizar com o Supabase ao voltar.
- Orçamento enviado fica congelado; mudar exige "Duplicar".
- Fontes e recursos precisam vir empacotados no app (nada de CDN obrigatória).
- Modo claro e escuro seguem o sistema.

## Brand Commitments
- Nome do app: PrintHub. Nome no orçamento para clientes: "PrintHub 3D" (configurável).

## Evidence on Hand
Dados reais do Pedro no Supabase (orçamentos, filamentos, impressoras). Não há depoimentos, logotipo próprio nem material de marca além do nome.

## Product Principles
1. O preço tem que ser explicável: cada real do valor final vem de uma parte identificável do custo.
2. Rapidez na oficina: o caminho até o preço é curto e cabe numa mão.
3. Nunca perder dado: salvar sempre funciona, com ou sem internet.
4. Avisar cedo: estoque baixo, impressão terminada e falha da IA aparecem antes de virarem problema.
