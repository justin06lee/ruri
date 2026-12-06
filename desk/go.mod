// ruri's desk helper: bangboo and hollow, used as libraries, built into
// ruri. The module path sits under bangboo's so that bangboo's internal
// packages are its to import; it is built only as part of ruri (Makefile,
// `make desk`), against the bangboo and hollow checkouts beside ruri.
module github.com/justin06lee/bangboo/ruri

go 1.26.0

require github.com/justin06lee/bangboo v0.2.0

require (
	github.com/coder/websocket v1.8.15 // indirect
	github.com/jezek/xgb v1.3.1 // indirect
	github.com/justin06lee/hollow v0.3.0 // indirect
	golang.org/x/image v0.46.0 // indirect
)

replace (
	github.com/justin06lee/bangboo => ../../bangboo
	github.com/justin06lee/hollow => ../../hollow
)
