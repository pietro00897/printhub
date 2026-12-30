# PrintHub

App para orçar impressões 3D com o custo real, controlar o estoque de filamento e
acompanhar as suas impressoras, com uma IA que avisa quando uma impressão falha.
Qualquer pessoa pode criar uma conta (e-mail e senha ou Google) e usar no celular
e no computador com os mesmos dados, direto no navegador ou instalado como app
pelo site: https://pietro00897.github.io/printhub/

> **In English:** an app for pricing 3D prints from their real cost (filament,
> energy, machine wear, labor, failure rate and marketplace fees), tracking
> filament stock and monitoring your printers. Sign up with e-mail or Google and
> use it on Android and Windows with the same data. An optional local agent talks
> to the printers (Klipper/Moonraker and Flashforge), slices files with OrcaSlicer
> and runs an ONNX failure detector (the open Obico model) that alerts through
> ntfy. React + TypeScript, packaged with Tauri (Windows) and Capacitor
> (Android), offline-first with Supabase sync.

## O que ele faz

- **Orçamento explicável:** cada real do preço final vem de uma parte do custo:
  filamento, energia, desgaste da máquina, mão de obra, taxa de falha e as
  comissões de cada canal (venda direta, Mercado Livre, Shopee).
- **Leitura de arquivos de impressão:** lê `.gcode`, `.3mf`, `.gx` e `.stl`, com
  visualizador 3D do modelo e do caminho da ferramenta camada por camada.
- **Suas impressoras:** a instalação nova vem com uma impressora de exemplo
  (Bambu Lab A1 Mini) para o orçamento funcionar na hora. Edite ou cadastre as
  suas em Config.
- **Fatiamento pelo agente:** o agente local fatia STL/3MF no OrcaSlicer ou no
  Orca-Flashforge e devolve tempo e peso ao app.
- **Estoque de filamento:** rolos por local, com aviso de estoque baixo.
- **Status das impressoras:** impressoras Klipper (Moonraker) e Flashforge (como
  a AD5X, também em modo só leitura) pelo agente.
- **IA de falhas:** o modelo ONNX aberto do Obico analisa a câmera, avisa pelo
  ntfy e pode pausar a impressão.
- **Funciona offline:** salva no aparelho e sincroniza quando volta a internet.
- **Envio para o cliente:** orçamento em PDF ou por WhatsApp.
- **Reportar problema:** um botão em todas as telas manda o relato (com versão,
  aparelho, tela e últimos erros, sem senhas nem e-mails) para quem mantém o app.

## Contas e dados

Cada conta só enxerga os próprios dados: todas as tabelas e pastas de arquivos
do Supabase têm regras (RLS) por usuário. Entrar pelo Google não pede nenhuma
configuração de banco de dados: os dados ficam no servidor do app, separados por
conta, e sincronizam entre celular e computador.

## Como está organizado

| Pasta | O que é |
|---|---|
| [`app/`](app) | React 19 + TypeScript + Vite, com Tauri (Windows) e Capacitor (Android). Visualizador 3D com three.js |
| [`agent/`](agent) | Node.js que roda no PC ou num Raspberry Pi: fatiador, impressoras, busca de preços e IA de falhas |
| [`cloud/`](cloud) | Supabase: migrações, políticas e funções em Deno |
| [`shared/`](shared) | Código usado pelo app e pelo agente |
| [`site/`](site) | Página de apresentação e montagem do site instalável (GitHub Pages) |
| [`docs/`](docs) | Configuração, especificações de design e planos de cada fase |

## Testes e CI

Vitest no app e no agente, Deno na nuvem e testes pgTAP das regras do banco.
O GitHub Actions roda lint, testes e build a cada push, e o workflow de release
gera o instalador do Windows, o APK do Android e os pacotes do agente.

```bash
cd app && npm ci && npm test
cd agent && npm ci && npm test
```

## Rodar localmente

1. Crie um projeto no Supabase e aplique as migrações de `cloud/supabase`.
2. Copie `app/.env.example` para `app/.env.local` e preencha a URL e a chave anon.
3. `cd app && npm ci && npm run dev`.
4. Para o login com Google, o cadastro e o botão de reportar problema, veja
   [`docs/setup.md`](docs/setup.md).
5. Para o agente, veja [`agent/README.md`](agent/README.md).

Mais detalhes na [especificação de design](docs/superpowers/specs/2026-10-13-printhub-design.md).
