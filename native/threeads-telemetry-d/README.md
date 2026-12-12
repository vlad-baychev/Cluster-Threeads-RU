# threeads-telemetry-d

The sender of Cluster Threeads' data sharing: an optional Store tool ("Cluster Threeads data sharing", listed in
`mgu-repo.json` next to the app). It sends only what the app collected after the driver said **Yes** on its screen;
with **Data sharing** off the app writes nothing and deletes what it had, so there is nothing to send.

- `sender.js` (root, the system's Node 8, `threeads-telemetry-d.service`): every 5 minutes (the first time 1 minute after
  start), while the uplink is connected (`/run/mgu-uplink/lease.json`), it lists
  `/var/opt/public/oap/oap_*/data/telemetry/outbox/<ms>-<n>.json` and POSTs each report, oldest first, at most 20 a
  round, to the URL in `endpoint.txt`. A file is deleted once the server answers 2xx, or a 4xx other than 408 / 429
  (refused for good); otherwise it stays for the next round. Files over 1 MB or not JSON are deleted; files that are not
  a Cluster Threeads schema 1 report are left alone. The log (`journalctl -u threeads-telemetry-d`) holds counts and
  status codes, never what a report contains.
- `post.js`: the request itself, in a child running as the tool's own **internet uid** (mgu-uplink lets out only the
  uids it lists, never root). Names are looked up with the lease's DNS servers; TLS uses mgu-python's CA bundle.
- `uid.js`: picks that uid (the lowest free above MainApp's app uid ranges), keeps it in `state/uids.json`, writes it to
  `state/internet-uids` (mgu-deploy) and to `/var/opt/mgu-uplink/uids.d/threeads-telemetry-d`.
- `sender.json` (0.1.2): after each round the service writes what it is doing (`state`: `ok`, `nothing to send`,
  `no uplink`, `no internet uid`, `send failed`, `server <code>`; `sent` since its start; `last` answer or error and
  when) into each install's `data/telemetry/` folder, for the app's status screen. Never any report content. Folders
  that are links are neither read nor written (they belong to the app's uid), and the file is written new (`O_EXCL`)
  and renamed, never through a link.
- `endpoint.txt`: the server's `https://` URL (`server/`; since 0.1.1 `https://cluster-threeads-telemetry.threeads.workers.dev/v1/report`). Empty: the service stays idle and logs
  `idle: no endpoint configured`.

Test: `node native/threeads-telemetry-d/test/test_sender.js`. Untested on a car.
