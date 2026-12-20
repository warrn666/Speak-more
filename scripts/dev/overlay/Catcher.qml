import QtQuick

Window {
    visibility: Window.FullScreen
    color: "#336699"
    onActiveChanged: console.warn(active ? "FOCUS-IN" : "FOCUS-OUT")
    Item { focus: true; Keys.onPressed: event => console.warn("KEY", event.key) }
    MouseArea {
        anchors.fill: parent
        onClicked: mouse => console.warn("click", Math.round(mouse.x), Math.round(mouse.y))
    }
}
