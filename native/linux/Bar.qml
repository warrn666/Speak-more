pragma ComponentBehavior: Bound
import QtQuick

Item {
    id: root
    width: 416
    height: 80
    property var command: ({})
    property var samples: []
    required property var events
    readonly property bool recording: command.state === "recording"
    readonly property bool starting: command.state === "starting"
    readonly property bool finishing: command.state === "finishing"
    readonly property bool correction: command.state === "correction"
    readonly property bool failed: command.state === "error"
    readonly property bool done: command.state === "done" && !command.message
    readonly property string caption: starting ? "正在开麦" : recording ? "正在录音"
                                      : finishing ? "正在整理" : done ? "已写好" : ""
    readonly property var hints: Qt.styleHints
    readonly property bool dark: hints.colorScheme === Qt.ColorScheme.Dark
    readonly property color ink: dark ? "#f8f8f8" : "#161616"
    readonly property color surface: dark ? "#0d0d0d" : "#fafafa"
    readonly property color ghost: dark ? "#353535" : "#e7e7e7"
    readonly property rect inputRect: Qt.rect(bar.x, bar.y, bar.width, bar.height)

    Rectangle {
        anchors.horizontalCenter: parent.horizontalCenter
        anchors.bottom: bar.top
        anchors.bottomMargin: 6
        visible: root.caption.length > 0 || root.correction
        width: Math.min(root.width, Math.ceil(root.correction ? pair.width : hint.implicitWidth) + 22)
        height: 24
        radius: 12
        color: root.surface
        border.color: bar.border.color

        Row {
            id: pair
            visible: root.correction
            anchors.centerIn: parent
            spacing: 8

            component Term: Text {
                textFormat: Text.PlainText
                elide: Text.ElideRight
                width: Math.min(176, implicitWidth)
                font.pixelSize: 13
                color: root.ink
            }
            Term { text: root.command.misheard || ""; opacity: 0.75 }
            Term { text: "→" }
            Term { text: root.command.standard || ""; font.bold: true }
        }

        Text {
            id: hint
            visible: !root.correction
            anchors.centerIn: parent
            width: parent.width - 20
            horizontalAlignment: Text.AlignHCenter
            textFormat: Text.PlainText
            elide: Text.ElideRight
            text: root.caption
                  + (root.command.message ? "  ·  " + root.command.message : "")
            font.pixelSize: 12
            color: root.ink
        }
    }

    Rectangle {
        id: bar
        anchors.horizontalCenter: parent.horizontalCenter
        anchors.bottom: parent.bottom
        readonly property int iconSpace: root.failed ? 24 : 0
        width: root.correction ? 192 : root.caption ? 160
               : Math.min(392, Math.ceil(message.implicitWidth) + 34 + iconSpace)
        height: Math.max(40, message.implicitHeight + 10)
        radius: 20
        color: root.surface
        border.color: root.dark ? "#383838" : "#d6d6d6"

        Row {
            anchors.centerIn: parent
            visible: root.recording || root.starting
            height: 22
            spacing: 2
            Repeater {
                model: 15
                Rectangle {
                    required property int index
                    readonly property int distance: Math.abs(index - 7)
                    readonly property real sample: root.samples[Math.ceil(distance / 2)] || 0
                    anchors.verticalCenter: parent.verticalCenter
                    width: 2
                    height: 2 + Math.round(20 * Math.sqrt(sample) * (1 - distance * 0.105))
                    radius: 1
                    color: root.ink
                }
            }
        }

        Row {
            visible: root.finishing
            anchors.centerIn: parent
            height: 22
            spacing: 3
            Repeater {
                model: [5, 10, 16, 12, 6, 4, 7, 13, 17, 11, 5]
                Rectangle {
                    required property int modelData
                    anchors.verticalCenter: parent.verticalCenter
                    height: modelData
                    width: 3
                    radius: 1.5
                    color: root.ink
                }
            }
        }

        Text {
            visible: root.failed
            x: 16
            anchors.verticalCenter: parent.verticalCenter
            text: "⚠"
            color: root.dark ? "#ffc753" : "#9b580f"
            font.pixelSize: 17
        }

        Text {
            id: message
            anchors.centerIn: parent
            anchors.horizontalCenterOffset: bar.iconSpace / 2
            width: parent.width - 32 - bar.iconSpace
            maximumLineCount: 2
            wrapMode: Text.Wrap
            elide: Text.ElideRight
            horizontalAlignment: Text.AlignHCenter
            textFormat: Text.PlainText
            text: root.done ? "✓" : root.caption ? "" : root.command.message || ""
            font.pixelSize: root.done ? 22 : 14
            color: root.ink
        }

        MouseArea {
            anchors.fill: parent
            enabled: root.command.state === "notice" && !!root.command.action
            cursorShape: Qt.PointingHandCursor
            onClicked: root.events.click(root.command.action)
        }

        component Button: Rectangle {
            id: button
            required property string label
            required property string action
            property bool primary: false
            width: 28
            height: 28
            radius: height / 2
            anchors.verticalCenter: parent.verticalCenter
            color: primary ? root.ink : root.ghost
            opacity: !enabled ? 0.35 : area.pressed ? 0.65 : area.containsMouse ? 0.85 : 1
            Text {
                anchors.centerIn: parent
                text: button.label
                color: button.primary ? root.surface : root.ink
                font.pixelSize: button.width === 28 ? 16 : 13
                font.bold: true
            }
            MouseArea {
                id: area
                anchors.fill: parent
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onClicked: root.events.click(button.action)
            }
        }

        Row {
            anchors.centerIn: parent
            visible: root.correction
            spacing: 6
            height: 28
            Button { width: 56; label: "加入"; action: "add"; primary: true }
            Button { width: 56; label: "记录"; action: "record" }
            Button { width: 56; label: "忽略"; action: "ignore" }
        }

        Button {
            x: 6
            visible: root.recording || root.starting
            label: "✕"
            action: "cancel"
        }
        Button {
            x: parent.width - width - 6
            visible: root.recording || root.starting
            enabled: root.recording
            primary: true
            label: "✓"
            action: "confirm"
        }
    }
}
