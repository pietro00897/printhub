---
name: PrintHub
description: Placa PEI. Orçamento de impressão 3D onde o preço é impresso camada por camada sobre chapa crua, grafite e dourado.
colors:
  chapa-crua: "#eef0ec"
  chapa-clara: "#e3e6e1"
  borda-clara: "#c9cec8"
  borda-forte-clara: "#a9b0aa"
  mudo-claro: "#59616a"
  papel: "#fafbf8"
  grafite-950: "#22282e"
  grafite-900: "#2b3238"
  grafite-800: "#343c44"
  grafite-700: "#3d464f"
  mudo-escuro: "#a3abb3"
  borda-forte-escura: "#56606a"
  trilho: "#20262c"
  trilho-escuro: "#191d22"
  placa-borda: "#3a434c"
  placa-borda-escura: "#46505a"
  tinta-placa: "#eef0ec"
  mudo-placa: "#a9b1b8"
  pei: "#b8862b"
  pei-claro: "#e0b04f"
  pei-hover: "#e8be62"
  pei-fundo: "#fbf5e6"
  pei-texto: "#85601a"
  pei-sombra: "#9c7428"
  bico: "#fff6de"
  prejuizo: "#f2867b"
  erro-claro: "#b42318"
  ok-claro: "#2f7d4f"
  ok-escuro: "#7bc79a"
typography:
  display:
    fontFamily: "'Archivo Variable', system-ui, sans-serif"
    fontSize: "58px"
    fontWeight: 720
    lineHeight: 1
    fontVariation: "wdth 68"
  headline:
    fontFamily: "'Archivo Variable', system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 680
    lineHeight: 1.1
    letterSpacing: "-0.02em"
    fontVariation: "wdth 112"
  title:
    fontFamily: "'Archivo Variable', system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 650
    fontVariation: "wdth 108"
  body:
    fontFamily: "'Archivo Variable', system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "'Archivo Variable', system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
  numeric:
    fontFamily: "'Archivo Variable', system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 650
    fontFeature: "tnum"
    fontVariation: "wdth 74"
rounded:
  camada: "2px"
  sm: "8px"
  btn: "10px"
  lg: "12px"
  xl: "16px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  plate: "22px"
components:
  button-primary:
    backgroundColor: "{colors.pei-claro}"
    textColor: "{colors.grafite-950}"
    rounded: "{rounded.btn}"
    padding: "8px 16px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.pei-hover}"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.grafite-900}"
    rounded: "{rounded.btn}"
    padding: "8px 16px"
    height: "44px"
  input:
    backgroundColor: "{colors.papel}"
    textColor: "{colors.grafite-900}"
    rounded: "{rounded.sm}"
    padding: "8px 12px"
    height: "42px"
  surface:
    backgroundColor: "{colors.papel}"
    rounded: "{rounded.lg}"
  nav-rail:
    backgroundColor: "{colors.trilho}"
    textColor: "{colors.tinta-placa}"
    width: "216px"
  price-plate:
    backgroundColor: "{colors.trilho}"
    textColor: "{colors.tinta-placa}"
    rounded: "{rounded.xl}"
    padding: "22px"
  chip:
    backgroundColor: "{colors.borda-clara}"
    textColor: "{colors.grafite-700}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
---

# Design System: PrintHub

## Overview

**Creative North Star: "A Placa PEI"**

A interface é a chapa de impressão: fundo cru e fosco (#eef0ec), grafite nas superfícies que carregam a decisão (trilho de navegação e painel de preço) e dourado PEI como o filamento que está sendo depositado. A ideia central é que o preço é impresso camada por camada, de baixo para cima: cada parte do custo vira uma barra depositada até o preço final. As cores reais dos filamentos aparecem como dado, nunca como decoração.

O resto do app é produto padrão e quieto: inputs, selects e botões nativos, listas em superfície única com divisórias finas, sem sombra. O movimento-assinatura fica concentrado no painel de preço e no "bico" dourado do trilho; fora deles a interface não anima por enfeite. Densidade média, pensada para o celular da oficina e para o PC, em pt-BR.

**Key Characteristics:**
- Dois temas (claro e escuro) pelo `prefers-color-scheme`; o painel grafite é escuro nos dois e usa cores fixas.
- Dourado PEI raro: ação principal, foco, camada de lucro, bico do trilho.
- Archivo variável com eixo de largura como único recurso de hierarquia tipográfica.
- Plano em repouso: separação por borda fina e tom, sombra só na placa de preço.
- Números sempre tabulares e condensados.

## Colors

Grafite frio e esverdeado, chapa crua clara, um único acento dourado. O Tailwind `zinc` foi remapeado para grafite e `orange` para dourado PEI em `@theme`; telas usam as classes `zinc-*` e `orange-*` e recebem a paleta Placa PEI.

### Primary
- **Dourado PEI** (pei, #9c7428 no claro, #b8862b no escuro): foco visível (outline 2px), cursor de texto, borda de foco dos campos no tema claro, diálogos inline (borda fina).
- **Dourado Filamento** (pei-claro, #e0b04f): fundo do botão primário, camada de lucro, texto de lucro no painel, bico do trilho, borda de foco no escuro. Hover do botão em pei-hover (#e8be62).
- **Dourado Escuro** (pei-texto, #85601a) e **Dourado Sombra** (pei-sombra, #9c7428): texto de chip dourado no claro e a base da pilha de camadas.

### Neutral
- **Chapa Crua** (#eef0ec): fundo do tema claro (zinc-50). **Papel** (#fafbf8): superfícies e campos (`white` remapeado).
- **Grafite** (#22282e fundo escuro, #2b3238 superfície escura): tema escuro; texto principal do claro é #2b3238.
- **Bordas**: #c9cec8 (claro), #3d464f (escuro); força em #a9b0aa e #56606a.
- **Mudo** (zinc-500 via `--muted`): #59616a no claro, #a3abb3 no escuro. Texto secundário e rótulos; o único cinza que muda por tema.
- **Trilho** (#20262c, #191d22 no escuro) e **Placa** (#20262c claro, #2b3238 escuro; borda #3a434c / #46505a; tinta #eef0ec; mudo #a9b1b8).
- **Camadas de custo**: escala fria de cinzas-azulados #56616b, #6c7882, #828e98, #97a2ab, #c3cad0 (energia, desgaste, mão de obra, falhas, extras, taxas); filamento usa a cor real da bobina.
- **Estados**: prejuízo #f2867b na placa, erro #b42318 / #f2867b, ok #2f7d4f / #7bc79a. Contorno de campo editável sobre a placa: `graphite-field` #828e98 (3:1 nos dois temas).

### Named Rules
**The Real Filament Rule.** A cor de uma bobina nunca é aproximada: a camada de filamento e a amostra redonda usam a cor cadastrada, com contorno inset para não sumir contra o fundo.

**The One Gold Rule.** Dourado marca ação principal, foco, lucro e o bico. Não colore títulos, ícones comuns nem fundos de seção.

## Typography

**Display, Body e Label:** Archivo Variable (fallback system-ui, sans-serif), eixo de largura (`wdth`) ativo.

**Character:** uma só família que muda de largura por função: expandida nos títulos, normal no texto, condensada nos números. O contraste de largura faz o trabalho que outro app faria com duas famílias.

### Hierarchy
- **Display** (720, 58px, 1.0, wdth 68): preço da placa; 26px na barra fixa do celular; 44/52px no resumo de projeto.
- **Headline** (680, 26px celular / 30px desktop, 1.1, -0.02em, wdth 112): título de tela (`h1`).
- **Title** (650, 16px, wdth 108): título de seção (`h2`).
- **Body** (400, 16px celular / 15px desktop, 1.45, wdth normal): texto corrido e campos.
- **Label** (500, 13px, cor mudo): rótulo de campo; ajuda em 12,5px.
- **Numeric** (utility `num`: tabular-nums, wdth 74; 20px/650 em totais): todo valor monetário, hora e quantidade.

### Named Rules
**The Width-As-Rank Rule.** Hierarquia por largura e peso do mesmo Archivo: títulos 108-112, números 68-80, texto 100. Não introduzir segunda família.

**The Tabular Money Rule.** Todo número que se compara com outro usa `num` (ou tabular-nums com wdth 68-80).

## Layout

Desktop: trilho grafite fixo à esquerda (216px, sticky, altura da janela), conteúdo à direita. O conteúdo tem 768px de largura máxima nas telas comuns e 1200px na tela de orçamento (`/` e `/orcamento/*`), onde o formulário divide espaço com a placa de preço, que fica sticky (top 24px) a partir de 1100px. Celular: navegação inferior fixa, formulário em coluna única, barra de preço fixa logo acima da navegação (60px + safe area) que some quando a placa completa está visível; padding lateral de 16px e respiro inferior de 96px.

Ritmo: espaçamento em passos de 4 (4, 8, 12, 16, 24); linhas de lista com `px-4 py-3`; campos com 42px de altura mínima e alvos de toque de 44px. Cabeçalho de tela com mais espaço acima (12/16px) do que abaixo. Listas são uma superfície única com divisórias, não cards soltos aninhados.

## Elevation & Depth

Plano por tonalidade e borda fina. Superfícies de conteúdo não têm sombra. A única sombra do sistema é ambiente e suave na placa de preço e na barra do celular: `0 1px 2px rgb(30 35 40 / .06), 0 8px 24px -12px rgb(30 35 40 / .18)` no claro; `0 1px 2px rgb(0 0 0 / .25), 0 10px 30px -14px rgb(0 0 0 / .5)` no escuro. Anel de foco dos campos: 3px dourado a 30%. Amostras e barras de peso usam contorno inset de 1px (preto 28% no claro, branco 30% no escuro).

### Named Rules
**The Flat Ground Rule.** Chapa, listas, formulários e diálogos são planos; só a placa grafite sobe, porque é o objeto central.

## Shapes

Cantos suaves e consistentes: campos 8px, botões 10px, superfícies e listas 12px, placa 16px (barra do celular 14px), chips e amostras em pílula. As camadas de preço são a exceção deliberada: barras de 26px de altura com canto de 2px, como material depositado. Bordas de 1px; estado vazio com borda tracejada; diálogo inline com borda dourada. A base da pilha de camadas é uma tira texturizada dourada escura de 8px (a chapa).

## Components

### Buttons
- **Shape:** 10px de raio, altura mínima 44px, ícone e texto com gap 8px.
- **Primary:** fundo dourado filamento (#e0b04f), texto grafite #22282e, peso 600, padding 8px 16px. Hover em #e8be62; ativo desloca 1px para baixo; desabilitado a 40%.
- **Secondary:** transparente com borda 1px de grafite claro; hover escurece a borda e aplica 5% de tinta.
- **Texto:** ação terciária em dourado (escuro no claro: #85601a; claro no escuro), sublinhado no hover.

### Inputs / Fields
- **Style:** fundo papel (grafite 900 no escuro), borda 1px, raio 8px, 42px de altura, rótulo acima em 13px mudo. Placeholder em mudo a 70%.
- **Focus:** borda dourada e anel de 3px a 30%. Campos de duração (`DurationInput`) aceitam 4h20, 37min ou 1:22 e mostram a leitura (`= 4h20`) ou o erro abaixo; destaque de campo por anel âmbar de 2px.
- **Error:** texto de erro = `text-danger` / `errorCls` (#b42318 claro, #f2867b escuro), sob o campo, com `aria-invalid`.

### Cards / Containers
- **Corner Style:** 12px. **Background:** papel / grafite 900. **Border:** 1px, sem sombra. Listas: superfície única com `divide-y`, linhas `px-4 py-3`, hover em 4% de tinta.

### Chips
- Pílula, 12px, peso 600. Tons: neutro, ok, bad, gold, warn; fundo claro com texto escuro no tema claro e o inverso no escuro.

### Navigation
Trilho grafite (#20262c; #191d22 no escuro) com marca de camadas empilhadas, "PrintHub" em wdth 118 e itens de 14,5px; ícones de traço 1,8px. Item ativo: peso 600, tinta clara e fundo branco a 6%. Selo de pendências em dourado. No celular vira barra inferior com rótulos de 11px. Indicador de sincronização com ponto de cor (verde, dourado pulsante, vermelho, cinza). O ponto tem tons por fundo (trilho escuro × página), em `DOT_RAIL` e `DOT_PAGE`.

### O Bico (signature)
Marca dourada que desliza até o item ativo em 320 ms (ease-out forte): barra vertical de 4x20px no trilho, horizontal de 22x3px na barra inferior.

### Placa de Preço (signature)
Painel grafite com o preço em display condensado, linha de lucro (ou prejuízo em #f2867b) e uma pilha de camadas lida de baixo para cima: filamento (cor real), energia, desgaste, mão de obra, falhas (hachura diagonal), embalagem e frete, taxas, lucro (dourado). Camadas zeradas somem, exceto o lucro; a largura é proporcional à maior camada, com mínimo de 3,5%. Sob a pilha vem a chapa texturizada, o custo de produção e o sugerido (visível só quando difere do final), o campo "Preço final" e as ações. Orçamento enviado congela o campo.

Movimento: ao montar, cada camada é impressa de baixo para cima com 70 ms de intervalo, 230 ms por passada (curva `cubic-bezier(.45,0,.2,1)`), revelação por clip da esquerda para a direita com o bico claro (#fff6de) percorrendo a borda, e o valor entra depois; ao editar, só camadas novas se imprimem e as larguras transitam em 280 ms. O preço sobe até o novo valor em 320 ms (ease-out quartic). Com movimento reduzido, só há fade de 200 ms e troca direta de número. No celular, a barra fixa mostra o preço e uma faixa proporcional das camadas positivas.

### Resumo de Projeto
Mesma placa grafite (raio 16px, mesma borda e sombra) com "Preço combinado" em 44/52px, e grade de custo, sugerido e lucro (dourado ou prejuízo) separada por divisória; as cores internas são fixas porque a placa é escura nos dois temas.

## Do's and Don'ts

### Do:
- **Do** usar os tokens remapeados (`zinc-*`, `orange-*`, `white`) e `--muted` para texto secundário; cor nova só com motivo de dado (cor de filamento).
- **Do** usar `num` em todo valor monetário, hora e quantidade.
- **Do** reservar o grafite escuro (#20262c) a trilho e painéis de preço/resumo; manter suas cores internas fixas nos dois temas.
- **Do** manter o foco visível: outline de 2px em #9c7428 no claro e #b8862b no escuro e, em campos, anel dourado de 3px.
- **Do** respeitar movimento reduzido: sem tween nem impressão de camada, apenas fade curto.
- **Do** dar alvos de toque de pelo menos 44px.

### Don't:
- **Don't** usar o dourado em decoração, títulos ou fundos de seção.
- **Don't** pôr sombra em cards, listas ou formulários; só a placa de preço.
- **Don't** apresentar o preço como número grande com três métricas e um acento: ele sempre vem acompanhado das camadas que o formam.
- **Don't** aproximar a cor de um filamento por uma cor da paleta.
- **Don't** adicionar segunda família tipográfica nem negrito pesado para hierarquia; use a largura do Archivo.
- **Don't** animar fora da placa de preço e do bico sem necessidade funcional.
