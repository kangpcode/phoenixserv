# Bundled `certutil` (Linux)

PhoeniXServ ships Mozilla NSS `certutil` so the local root CA can be added to the
NSS databases that Chrome/Chromium/Edge and Firefox read on Linux, even when
`libnss3-tools` is not installed on the machine.

| Path                     | Source                                                        |
| ------------------------ | ------------------------------------------------------------- |
| `linux-x64/certutil`     | Ubuntu 22.04 `libnss3-tools` 3.98-1build1 (`amd64`)            |
| `linux-arm64/certutil`   | Ubuntu 22.04 `libnss3-tools` 3.98-1build1 (`arm64`)            |

The binary is dynamically linked against the system NSS libraries
(`libnss3`, `libnssutil3`, `libsmime3`, `libssl3`, `libnspr4`). Every browser that
needs the import already depends on those libraries, so only `certutil` itself is
bundled. A `certutil` installed by the distribution is always preferred; this copy
is the fallback.

`certutil` is part of Mozilla NSS and is licensed under the Mozilla Public License
2.0 (https://www.mozilla.org/MPL/2.0/). Sources: https://hg.mozilla.org/projects/nss
