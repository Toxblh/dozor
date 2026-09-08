/* Dozor — «поверх всего» и затемнение экрана, как у модальных окон GNOME.
 *
 * Откуда это вообще берётся у gcr (запрос GPG/ssh-ключа): сам gcr ничего не
 * затемняет — gcr-prompter это обычное GTK-окно. Затемняет GNOME Shell: он
 * владеет именем org.gnome.keyring.SystemPrompter и рисует запрос ВНУТРИ себя
 * (ModalDialog: dim-актор + pushModal), а gcr-prompter запускается только как
 * фолбэк там, где Shell'а нет. Постороннему окну (нам) Shell такого не даёт,
 * поэтому два пути:
 *   - wlroots (niri/sway/Hyprland): layer-shell — диалог в overlay-слое с
 *     эксклюзивной клавиатурой, затемнение — панель в слое ниже на каждый
 *     монитор;
 *   - GNOME: наше расширение (метод Dim) кладёт затемняющий актор в
 *     window_group и поднимает над ним окно агента.
 */

namespace Modal {

GenericArray<Gtk.Window>? dims = null;

Gtk.Window dim_window (Gdk.Monitor mon) {
    var w = new Gtk.Window ();
    w.add_css_class ("dozor-dim");
    GtkLayerShell.init_for_window (w);
    GtkLayerShell.set_namespace (w, "dozor-dim");
    GtkLayerShell.set_monitor (w, mon);
    GtkLayerShell.set_layer (w, GtkLayerShell.Layer.TOP);
    GtkLayerShell.set_exclusive_zone (w, -1);   // накрыть и панели
    GtkLayerShell.set_anchor (w, GtkLayerShell.Edge.LEFT, true);
    GtkLayerShell.set_anchor (w, GtkLayerShell.Edge.RIGHT, true);
    GtkLayerShell.set_anchor (w, GtkLayerShell.Edge.TOP, true);
    GtkLayerShell.set_anchor (w, GtkLayerShell.Edge.BOTTOM, true);
    return w;
}

/* Вызывать ДО present(): layer-shell настраивается на нереализованном окне. */
public void enter (Gtk.Window dlg) {
    if (!GtkLayerShell.is_supported ()) { gnome_dim (true); return; }

    GtkLayerShell.init_for_window (dlg);
    GtkLayerShell.set_namespace (dlg, "dozor");
    GtkLayerShell.set_layer (dlg, GtkLayerShell.Layer.OVERLAY);
    GtkLayerShell.set_keyboard_mode (dlg, GtkLayerShell.KeyboardMode.EXCLUSIVE);

    dims = new GenericArray<Gtk.Window> ();
    var mons = Gdk.Display.get_default ().get_monitors ();
    for (uint i = 0; i < mons.get_n_items (); i++) {
        var w = dim_window ((Gdk.Monitor) mons.get_item (i));
        dims.add (w);
        w.present ();
    }
}

public void leave () {
    if (dims == null) { gnome_dim (false); return; }
    foreach (var w in dims) w.destroy ();
    dims = null;
}

void gnome_dim (bool on) {
    try {
        var bus = Bus.get_sync (BusType.SESSION);
        bus.call_sync ("org.gnome.Shell", "/ru/toxblh/Dozor", "ru.toxblh.Dozor",
                       on ? "Dim" : "Undim",
                       on ? new Variant ("(i)", (int) Posix.getpid ()) : (Variant?) null,
                       null, DBusCallFlags.NONE, 2000);
    } catch (Error e) { /* не GNOME или расширение выключено — живём без затемнения */ }
}

}
