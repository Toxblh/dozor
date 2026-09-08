// Dozor:
// 1. Отключает встроенный polkit-агент GNOME Shell, чтобы вместо него
//    регистрировался агент Dozor (systemd user unit dozor.service).
//    ComponentManager диффует списки компонентов при смене session mode,
//    поэтому одного _disableComponent хватает: lock/unlock его не возвращает.
//    Компонент создаётся асинхронно при старте Shell — если нас включили
//    раньше, ждём его появления (появился => уже enable()'нут => гасим).
// 2. Экспортирует DBus-метод FocusApp: Shell не пускает посторонних к
//    org.gnome.Shell.FocusApp, а изнутри Shell активировать окно можно.
// 3. Экспортирует Dim/Undim: затемнение экрана под окном агента. Своим
//    модальным окнам (polkit, запрос ключа от gcr) Shell рисует dim сам —
//    чужому окну не даёт, поэтому актор кладём в window_group и держим окно
//    агента над ним. На wlroots-композиторах это делает сам агент (layer-shell).

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const IFACE = `
<node>
  <interface name="ru.toxblh.Dozor">
    <method name="FocusApp">
      <arg type="s" direction="in" name="desktop_id"/>
    </method>
    <method name="Dim">
      <arg type="i" direction="in" name="pid"/>
    </method>
    <method name="Undim"/>
  </interface>
</node>`;

export default class DozorExtension {
    enable() {
        this._retry = 0;
        if (!this._disableShellAgent()) {
            let tries = 0;
            this._retry = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
                if (this._disableShellAgent() || ++tries >= 30) {
                    this._retry = 0;
                    return GLib.SOURCE_REMOVE;
                }
                return GLib.SOURCE_CONTINUE;
            });
        }
        this._dbus = Gio.DBusExportedObject.wrapJSObject(IFACE, this);
        this._dbus.export(Gio.DBus.session, '/ru/toxblh/Dozor');
    }

    disable() {
        if (this._retry) {
            GLib.Source.remove(this._retry);
            this._retry = 0;
        }
        this._undim();
        this._dbus?.unexport();
        this._dbus = null;
        Main.componentManager._enableComponent('polkitAgent');
    }

    _disableShellAgent() {
        if (!Main.componentManager._allComponents.polkitAgent)
            return false;
        Main.componentManager._disableComponent('polkitAgent');
        return true;
    }

    FocusApp(desktopId) {
        Shell.AppSystem.get_default().lookup_app(desktopId)?.activate();
    }

    Dim(pid) {
        this._undim();
        this._pid = pid;
        this._dim = new St.Widget({
            style: 'background-color: rgba(0,0,0,0.45);',
            x: 0, y: 0, width: global.stage.width, height: global.stage.height,
        });
        global.window_group.add_child(this._dim);
        // окно агента могло ещё не смапиться — restacked придёт, когда смапится
        this._restacked = global.display.connect('restacked', () => this._raise());
        this._raise();
    }

    Undim() {
        this._undim();
    }

    _raise() {
        if (!this._dim)
            return;
        global.window_group.set_child_above_sibling(this._dim, null);
        for (const actor of global.get_window_actors()) {
            if (actor.meta_window.get_pid() !== this._pid)
                continue;
            if (!actor.meta_window.is_above())
                actor.meta_window.make_above();   // рекурсии нет: второй раз is_above() уже true
            global.window_group.set_child_above_sibling(actor, this._dim);
        }
    }

    _undim() {
        if (this._restacked) {
            global.display.disconnect(this._restacked);
            this._restacked = 0;
        }
        this._dim?.destroy();
        this._dim = null;
    }
}
