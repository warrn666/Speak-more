import Foundation

// 部分编辑器只给选区范围。范围和文本长度都按 UTF-16 计，不读取整个输入框来做切片。
func selectedText(secure: Bool, direct: () -> String?, range: () -> NSRange?,
                  string: (NSRange) -> String?, focused: () -> Bool) -> String? {
    guard !secure else { return nil }
    if let text = direct(), !text.isEmpty { return focused() ? text : nil }
    guard let selected = range(), selected.location >= 0, selected.length > 0,
          selected.location <= Int.max - selected.length,
          let text = string(selected), text.utf16.count == selected.length,
          range() == selected, focused() else { return nil }
    return text
}
