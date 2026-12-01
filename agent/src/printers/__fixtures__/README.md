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
  Conferidos depois na impressora (29/10/2026): `MachineStatus: BUILDING` (também durante o aquecimento inicial, com `Layer: 0/N`),
  `PAUSED` (`MoveMode: PAUSED`) e `READY` (`MoveMode: READY`, `CurrentFile:` vazio, `Layer: 0/0`).
  `BUILDING_FROM_SD`, `HEATING`, `BUSY`, `PAUSING`, `BUILDING_COMPLETED` e `COMPLETED` vêm só da documentação.
- A câmera MJPEG da AD5X fica em `http://IP:8080/?action=stream` (sem modo LAN).

## Moonraker (Neptune)

Fonte: documentação oficial do Moonraker, https://moonraker.readthedocs.io/en/latest/external_api/history/ (`GET /server/history/list`)
e https://moonraker.readthedocs.io/en/latest/external_api/file_manager/#get-gcode-metadata (`GET /server/files/metadata`).
As impressoras estavam fora de alcance: os valores são inventados, mas o formato segue a documentação.

- `moonraker-history.json`: resposta de `/server/history/list?limit=5&order=desc` com um trabalho `in_progress`, um `cancelled`
  (`filament_used` 3456.7 mm de `filament_total` 8040.2 mm, `filament_weight_total` 24.0 g) e um `completed`. `filament_used` está em mm.
  Status possíveis documentados: `completed`, `cancelled`, `klippy_shutdown`, `klippy_disconnect`, `server_exit`, `interrupted`, `in_progress`.

- `moonraker-files-list.json`: resposta de `GET /server/files/list?root=gcodes` (`{"result":[{path, modified, size, permissions}]}`; `modified` em segundos Unix, com fração).
  Inclui subpastas, nomes com espaço, parênteses e `#`, um arquivo que não é `.gcode` e um de 70 MB (acima do limite do catálogo).
- `moonraker-files-metadata.json`: resposta de `GET /server/files/metadata?filename=...` (`filament_weight_total`, `estimated_time`, `slicer`, `thumbnails`...).
- Estas duas fixtures foram **montadas pela documentação** (https://moonraker.readthedocs.io/en/latest/external_api/file_manager/), não capturadas ao vivo: as impressoras estavam fora de alcance e os valores são inventados.
