# PrintHub

App pessoal para orçar impressões 3D com o custo real, controlar o estoque de
filamento e acompanhar duas impressoras (Elegoo Neptune 4 Pro e Flashforge
AD5X), com uma IA que avisa quando uma impressão falha.

> **In English:** a personal app for pricing 3D prints from their real cost
> (filament, energy, machine wear, labor, failure rate and marketplace fees),
> tracking filament stock and monitoring two printers. A local agent talks to the
> printers, slices files with OrcaSlicer and runs an ONNX failure detector that
> sends alerts through ntfy (using the open Obico model). React + TypeScript, packaged with Tauri (Windows)
> and Capacitor (Android), offline-first with Supabase sync.

## O que ele faz

- **Orçamento explicável:** cada real do preço final vem de uma parte do custo:
  filamento, energia, desgaste da máquina, mão de obra, taxa de falha e as
  comissões de cada canal (venda direta, Mercado Livre, Shopee).
- **Leitura de arquivos de impressão:** lê `.gcode`, `.3mf`, `.gx` e `.stl`, com
  visualizador 3D do modelo e do caminho da ferramenta camada por camada.
- **Fatiamento pelo agente:** o agente local fatia STL/3MF no OrcaSlicer ou no
  Orca-Flashforge e devolve tempo e peso ao app.
- **Estoque de filamento:** rolos por local, com aviso de estoque baixo.
- **Impressoras:** lê o estado da Neptune 4 Pro (Klipper/Moonraker) e da AD5X
  (protocolo da Flashforge em modo só leitura).
- **IA de falhas:** o modelo ONNX aberto do Obico analisa a câmera, avisa pelo ntfy e pode
  pausar a impressão.
- **Funciona offline:** salva no IndexedDB e sincroniza com o Supabase quando
  volta a internet.
- **Envio para o cliente:** orçamento em PDF ou por WhatsApp.

## Como está organizado

| Pasta | O que é |
|---|---|
| [`app/`](app) | React 19 + TypeScript + Vite, com Tauri (Windows) e Capacitor (Android). Visualizador 3D com three.js |
| [`agent/`](agent) | Node.js que roda no PC ou num Raspberry Pi: fatiador, impressoras, busca de preços e IA de falhas |
| [`cloud/`](cloud) | Supabase: migrações, políticas e funções em Deno |
| [`shared/`](shared) | Código usado pelo app e pelo agente |
| [`docs/`](docs) | Especificações de design e planos de cada fase |

## Testes e CI

São mais de 180 arquivos de teste (Vitest no app e no agente, Deno na nuvem).
O GitHub Actions roda lint, testes e build a cada push, e o workflow de release
gera o instalador do Windows, o APK do Android e os pacotes do agente.

```bash
cd app && npm ci && npm test
cd agent && npm ci && npm test
```

## Rodar localmente

1. Crie um projeto no Supabase e aplique as migrações de `cloud/supabase`.
2. Copie `app/.env.example` para `app/.env` e preencha a URL e a chave anon.
3. `cd app && npm ci && npm run dev`.
4. Para o agente, veja [`agent/README.md`](agent/README.md).

Mais detalhes na [especificação de design](docs/superpowers/specs/2026-10-13-printhub-design.md).
