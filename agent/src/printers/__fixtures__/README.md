# Fixtures e referências do driver Flashforge

Fonte: https://github.com/Parallel-7/flashforge-api-docs (baixado em 2026-10-14).

- `endpoints_ad5x_1.2.1.yaml`: OpenAPI da AD5X (`endpoints/endpoints_ad5x_1.2.1.yaml`). Define /detail, /control (jobCtl, moveCtrl, homingCtrl, ...),
  /printGcode e /uploadGcode. Os schemas `LightControlCmd` e `TemperatureCtlCmd` são referenciados mas **não definidos** no YAML.
- Wiki do mesmo repositório (`https://raw.githubusercontent.com/wiki/Parallel-7/flashforge-api-docs/<página>.md`), usada onde o YAML é omisso:
  - `HTTP-REST-API.md`: `lightControl_cmd` (`status` open/close), `temperatureCtl_cmd` (`rightNozzle` 0-265, `platform` 0-100), estados de `/detail`, tempos (`estimatedTime` = restante), upload.
  - `AD5X.md`: `moveCtrl_cmd`, `homingCtrl_cmd` (sempre todos os eixos).
  - `TCP-Protocol.md`: canal 8899 (`~G28`, `~G1`, `~M104`, `~M146`), **não usado** nesta fase (tudo coberto pelo HTTP).
