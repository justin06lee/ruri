// ruri-desk is ruri's hands on screens: bangboo and hollow, used as
// libraries and carried inside ruri, so nothing is installed beside it.
//
// ruri's server starts it and talks to it (server/desks.ts):
//
//	ruri-desk gateway       bangboo's gateway on a free loopback port: this
//	                        computer's own screen as a desk (local/desktop),
//	                        the hollow hosts' desks, and the <phaethon-desk>
//	                        element that shows one live. The first line out
//	                        is {"port": N}; it stops when stdin closes.
//	ruri-desk mcp           bangboo's tools for an agent, over stdio
//	ruri-desk check         whether this computer's screen can be seen and
//	                        driven (macOS asks for Screen Recording and
//	                        Accessibility), as one JSON line
//	ruri-desk hosts         the hollow hosts, each with how it is now, as JSON
//	ruri-desk desks         every host's running desks, as JSON
//	ruri-desk host-add CODE a host, by the connect code `hollow connect` gave
//	ruri-desk host-rm NAME  forget a host
//	ruri-desk scan          hollows answering on the tailnet, as JSON
//
// The master token comes from ruri in RURI_DESK_TOKEN and is never written
// down; BANGBOO_HOME (set by ruri to a folder of its own) holds the hosts.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/justin06lee/hollow/api"

	"github.com/justin06lee/bangboo/internal/gateway"
	"github.com/justin06lee/bangboo/internal/hosts"
	"github.com/justin06lee/bangboo/internal/local"
	"github.com/justin06lee/bangboo/internal/mcp"
	"github.com/justin06lee/bangboo/internal/tools"
)

const version = "ruri"

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: ruri-desk gateway | mcp | check | hosts | host-add CODE | host-rm NAME | scan")
		os.Exit(2)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	var err error
	switch os.Args[1] {
	case "gateway":
		err = serveGateway(ctx, os.Args[2:])
	case "mcp":
		err = serveMCP(ctx)
	case "check":
		err = check()
	case "hosts":
		err = listHosts(ctx)
	case "desks":
		err = listDesks(ctx)
	case "host-add":
		err = addHost(os.Args[2:])
	case "host-rm":
		err = removeHost(os.Args[2:])
	case "scan":
		err = scan(ctx)
	default:
		err = fmt.Errorf("no such command: %s", os.Args[1])
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "ruri-desk:", err)
		os.Exit(1)
	}
}

func say(v any) error {
	return json.NewEncoder(os.Stdout).Encode(v)
}

// serveGateway is bangboo's gateway, on loopback, for ruri's server alone:
// it proxies the window's requests here, so the window's origin is the
// gateway's own by the time they arrive (server/desks.ts).
func serveGateway(ctx context.Context, args []string) error {
	token := os.Getenv("RURI_DESK_TOKEN")
	if token == "" {
		return errors.New("RURI_DESK_TOKEN is not set")
	}
	reg, err := hosts.Load()
	if err != nil {
		return err
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	s, err := gateway.New(gateway.Config{
		Addr:     ln.Addr().String(),
		Registry: reg,
		Token:    token,
		Logf:     log.New(os.Stderr, "", 0).Printf,
	})
	if err != nil {
		return err
	}
	if err := say(map[string]int{"port": ln.Addr().(*net.TCPAddr).Port}); err != nil {
		return err
	}
	// ruri holds stdin open for as long as it wants the gateway: when ruri
	// goes, however it goes, so does this
	ctx, cancel := context.WithCancel(ctx)
	go func() {
		_, _ = io.Copy(io.Discard, os.Stdin)
		cancel()
	}()
	return s.Serve(ctx, ln)
}

func serveMCP(ctx context.Context) error {
	reg, err := hosts.Load()
	if err != nil {
		return err
	}
	return mcp.New(tools.NewSession(reg, ""), "ruri-desk", version).Serve(ctx, os.Stdin, os.Stdout)
}

// check answers whether this computer's screen works as a desk: one frame
// and the pointer — or, on a Wayland desktop, whose portal asks the person
// at the screen before sharing it, everything short of asking, so opening a
// menu never puts a question on somebody's screen. What is missing is said
// as it is (macOS's grants, GStreamer's PipeWire plugin).
func check() error {
	answer := map[string]any{"ok": false}
	d, err := local.Open(local.Person)
	if err == nil {
		var w, h int
		if w, h, err = d.Ready(); err == nil {
			answer = map[string]any{"ok": true}
			if w > 0 && h > 0 {
				answer["width"], answer["height"] = w, h
			}
		}
	}
	if err != nil {
		answer["error"] = err.Error()
	}
	return say(answer)
}

type hostView struct {
	Name  string    `json:"name"`
	URLs  []string  `json:"urls"`
	Added time.Time `json:"added"`
	// What the host said when asked just now; absent when it didn't answer
	// (Error says why).
	Status *api.Status `json:"status,omitempty"`
	Error  string      `json:"error,omitempty"`
}

// listHosts is every host, each asked how it is at once: a few seconds at
// most, however many there are.
func listHosts(ctx context.Context) error {
	reg, err := hosts.Load()
	if err != nil {
		return err
	}
	list := reg.List()
	out := make([]hostView, len(list))
	var wg sync.WaitGroup
	for i, h := range list {
		out[i] = hostView{Name: h.Name, URLs: h.URLs, Added: h.Added}
		wg.Add(1)
		go func(v *hostView) {
			defer wg.Done()
			c, err := reg.Client(v.Name)
			if err == nil {
				ask, cancel := context.WithTimeout(ctx, 5*time.Second)
				defer cancel()
				var st api.Status
				if st, err = c.Status(ask); err == nil {
					v.Status = &st
					return
				}
			}
			v.Error = err.Error()
		}(&out[i])
	}
	wg.Wait()
	return say(out)
}

type deskView struct {
	Handle string `json:"handle"`
	Host   string `json:"host"`
	Name   string `json:"name"`
	State  string `json:"state"`
}

// listDesks is the desks agents have running, every host asked at once;
// a host that doesn't answer has none to show.
func listDesks(ctx context.Context) error {
	reg, err := hosts.Load()
	if err != nil {
		return err
	}
	list := reg.List()
	found := make([][]deskView, len(list))
	var wg sync.WaitGroup
	for i, h := range list {
		wg.Add(1)
		go func(i int, name string) {
			defer wg.Done()
			c, err := reg.Client(name)
			if err != nil {
				return
			}
			ask, cancel := context.WithTimeout(ctx, 5*time.Second)
			defer cancel()
			ds, err := c.Desks(ask)
			if err != nil {
				return
			}
			for _, d := range ds {
				label := d.Name
				if label == "" {
					label = d.ID
				}
				found[i] = append(found[i], deskView{Handle: name + "/" + d.ID, Host: name, Name: label, State: d.State})
			}
		}(i, h.Name)
	}
	wg.Wait()
	out := []deskView{}
	for _, f := range found {
		out = append(out, f...)
	}
	return say(out)
}

func addHost(args []string) error {
	if len(args) < 1 || strings.TrimSpace(args[0]) == "" {
		return errors.New("host-add needs a connect code")
	}
	reg, err := hosts.Load()
	if err != nil {
		return err
	}
	name := ""
	if len(args) > 1 {
		name = args[1]
	}
	h, err := reg.Add(strings.TrimSpace(args[0]), name)
	if err != nil {
		return err
	}
	return say(hostView{Name: h.Name, URLs: h.URLs, Added: h.Added})
}

func removeHost(args []string) error {
	if len(args) < 1 {
		return errors.New("host-rm needs a host's name")
	}
	reg, err := hosts.Load()
	if err != nil {
		return err
	}
	return reg.Remove(args[0])
}

func scan(ctx context.Context) error {
	reg, err := hosts.Load()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	found := reg.Scan(ctx, 0)
	if found == nil {
		found = []hosts.Found{}
	}
	return say(found)
}
