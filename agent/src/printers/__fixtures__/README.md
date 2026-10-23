# Fixtures e referências do driver Flashforge

Fonte: https://github.com/Parallel-7/flashforge-api-docs (baixado em 2026-10-14).

- `endpoints_ad5x_1.2.1.yaml`: OpenAPI da AD5X (`endpoints/endpoints_ad5x_1.2.1.yaml`). Define /detail, /control (jobCtl, moveCtrl, homingCtrl, ...),
  /printGcode e /uploadGcode. Os schemas `LightControlCmd` e `TemperatureCtlCmd` são referenciados mas **não definidos** no YAML.
- Wiki do mesmo repositório (`https://raw.githubusercontent.com/wiki/Parallel-7/flashforge-api-docs/<página>.md`), usada onde o YAML é omisso:
  - `HTTP-REST-API.md`: `lightControl_cmd` (`status` open/close), `temperatureCtl_cmd` (`rightNozzle` 0-265, `platform` 0-100), estados de `/detail`, tempos (`estimatedTime` = restante), upload.
  - `AD5X.md`: `moveCtrl_cmd`, `homingCtrl_cmd` (sempre todos os eixos).
  - `TCP-Protocol.md`: canal 8899. O driver HTTP (`flashforge`) não o usa. O driver `flashforge-readonly` usa **só leitura** (`~M115`, `~M27`, `~M119`, `~M105`, sem `~M601`),
    com lista branca em `flashforgeTcp.ts`; nunca envia `~G28`, `~G1`, `~M104`, `~M146` nem outro comando de controle.
- `ad5x-tcp-3.1.7.txt`: respostas reais da AD5X (firmware 3.1.7, imprimindo) aos quatro comandos de leitura, sem número de série nem MAC reais.
  Só `MachineStatus: BUILDING` foi visto; os demais valores ainda precisam ser conferidos na impressora.
- A câmera MJPEG da AD5X fica em `http://IP:8080/?action=stream` (sem modo LAN).
