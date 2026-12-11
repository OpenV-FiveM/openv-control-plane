# openv-control-plane

The in-game staff panel of [OpenV](https://github.com/OpenV-FiveM/openv): config records and the kernel's operator
tools as screens. It reaches the kernel only through the SDK, and its screens are module views rendered inside
`openv-ui`. Every section shows only to holders of its permission node, and the server re-checks every call.

Built so far: the panel (opened with Home, the `admin_menu` bind) and the Doctor section. Config editing with
Draft → Publish → Rollback, players and sessions, roles, taxes, the ledger explorer, the live monitor and the 3D
builders follow.

Reference: [Control Plane](https://openv-fivem.github.io/openv/reference/control-plane/).

MIT licensed.
