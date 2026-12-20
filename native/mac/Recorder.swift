import AVFoundation
import Foundation

private let microphoneReason = "请在系统设置 → 隐私与安全性 → 麦克风中允许 SpeakMore"

final class Recorder {
    private let output: FileHandle?
    private let queue = DispatchQueue(label: "speakmore.audio")
    private var session: Recording? {
        didSet {
            let active = session != nil
            DispatchQueue.main.async { [onCapture] in onCapture(active) }
        }
    }
    private let onCapture: (Bool) -> Void

    init(onCapture: @escaping (Bool) -> Void) {
        self.onCapture = onCapture
        // 在 AppKit 等库打开其他文件、可能占用 fd 3 之前检查。
        let flags = fcntl(3, F_GETFL)
        output = flags >= 0 && (flags & O_ACCMODE) != O_RDONLY
            ? FileHandle(fileDescriptor: 3, closeOnDealloc: false) : nil
    }

    func report() -> Message {
        guard AVCaptureDevice.authorizationStatus(for: .audio) == .authorized else {
            return capability("none", reason: microphoneReason)
        }
        guard output != nil else { return capability("none", reason: "no_pcm_channel") }
        guard AVCaptureDevice.default(for: .audio) != nil else {
            return capability("none", reason: "未找到麦克风")
        }
        return capability("pcm")
    }

    func handle(_ name: String, id: Int) {
        queue.async { [self] in
            if name == "record" {
                guard session == nil, let number = UInt32(exactly: id), let output,
                      report()["available"] as? Bool == true else {
                    let reason = report()["reason"] as? String ?? "麦克风不可用"
                    return emit(["event": "recordingError", "id": id, "message": reason])
                }
                let current = Recording(id: number, output: output)
                session = current
                do {
                    try current.start { [weak self, weak current] buffer in
                        guard let self, let current else { return }
                        self.queue.async {
                            guard self.session === current else { return }
                            guard let buffer, current.process(buffer) else { return self.fail(current) }
                        }
                    }
                    watch(current)
                } catch { fail(current) }
                return
            }
            guard let current = session, current.id == id else { return }
            current.close()
            if name == "cancel" {
                session = nil
            } else {
                // 停 tap 时已经交出的最后一个缓冲区先处理，再排空转换器并发送结束帧。
                queue.async { [self] in
                    guard session === current else { return }
                    if current.process(nil) { session = nil } else { fail(current) }
                }
            }
        }
    }

    private func watch(_ current: Recording) {
        queue.asyncAfter(deadline: .now() + 1) { [weak self, weak current] in
            guard let self, let current, self.session === current, current.installed else { return }
            if ProcessInfo.processInfo.systemUptime - current.lastAudio > 5 || !current.engine.isRunning {
                self.fail(current)
            } else {
                self.watch(current)
            }
        }
    }

    private func fail(_ current: Recording) {
        current.close()
        session = nil
        emit(["event": "recordingError", "id": current.id, "message": "麦克风已断开或没有数据"])
    }

    func shutdown() {
        queue.sync {
            session?.close()
            session = nil
        }
    }
}

private enum AudioError: Error { case invalidFormat }

private final class Recording {
    let id: UInt32
    let engine = AVAudioEngine()
    var lastAudio = ProcessInfo.processInfo.systemUptime
    private let output: FileHandle
    private var converter: AVAudioConverter?
    private var started = false
    private(set) var installed = false

    init(id: UInt32, output: FileHandle) {
        self.id = id
        self.output = output
    }

    func start(receive: @escaping (AVAudioPCMBuffer?) -> Void) throws {
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0,
              let mono = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000,
                                       channels: 1, interleaved: false),
              let converter = AVAudioConverter(from: format, to: mono) else {
            throw AudioError.invalidFormat
        }
        self.converter = converter
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
            // tap 的缓冲区可被复用。复制后在串行队列转换、写管道，避免占用音频线程。
            guard buffer.frameLength > 0 else { return }
            guard let copy = AVAudioPCMBuffer(pcmFormat: buffer.format, frameCapacity: buffer.frameLength) else {
                return receive(nil)
            }
            copy.frameLength = buffer.frameLength
            let source = UnsafeMutableAudioBufferListPointer(buffer.mutableAudioBufferList)
            let dest = UnsafeMutableAudioBufferListPointer(copy.mutableAudioBufferList)
            for i in source.indices {
                guard let from = source[i].mData, let to = dest[i].mData,
                      source[i].mDataByteSize <= dest[i].mDataByteSize else { return receive(nil) }
                memcpy(to, from, Int(source[i].mDataByteSize))
            }
            receive(copy)
        }
        installed = true
        engine.prepare()
        try engine.start()
    }

    func close() {
        guard installed else { return }
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        installed = false
    }

    // nil 只表示正常停录。转换器跨缓冲区保持重采样状态。
    func process(_ input: AVAudioPCMBuffer?) -> Bool {
        guard let converter, let result = AVAudioPCMBuffer(pcmFormat: converter.outputFormat,
                                                          frameCapacity: 4096) else { return false }
        var pending = input
        repeat {
            result.frameLength = 0
            let status = converter.convert(to: result, error: nil) { _, state in
                if let buffer = pending {
                    pending = nil
                    state.pointee = .haveData
                    return buffer
                }
                state.pointee = input == nil ? .endOfStream : .noDataNow
                return nil
            }
            guard status != .error else { return false }
            if result.frameLength > 0 {
                guard let samples = result.int16ChannelData?[0] else { return false }
                let count = Int(result.frameLength)
                guard write(Data(bytes: samples, count: count * 2)) else { return false }
                lastAudio = ProcessInfo.processInfo.systemUptime
                if !started {
                    started = true
                    emit(["event": "recording", "id": id])
                }
                let peak = UnsafeBufferPointer(start: samples, count: count).reduce(0) { max($0, abs(Int($1))) }
                emit(["event": "level", "id": id, "value": Double(peak) / 32768])
            }
            if status == .endOfStream { return input == nil && write(Data()) }
            if status == .inputRanDry { return input != nil }
            if result.frameLength == 0 { return false }
        } while true
    }

    private func write(_ payload: Data) -> Bool {
        do {
            try output.write(contentsOf: pcmFrame(id: id, payload: payload))
            return true
        } catch { return false }
    }
}
