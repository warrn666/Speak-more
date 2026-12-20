# scripts/build/rpm.sh 从 package.json 读取 app_version，单独解析 spec 时使用下列默认值。
%{!?app_version:%global app_version 0.1.1}
%{!?app_release:%global app_release 1}
%global debug_package %{nil}
%global app_id io.github.warrn666.VoiceInput
%global appdir %{_libexecdir}/%{name}

Name:           speakmore
Version:        %{app_version}
Release:        %{app_release}%{?dist}
Summary:        Voice dictation with transcription and text polishing
License:        MIT
URL:            https://github.com/warrn666/Speak-more
Source0:        %{name}-%{version}.tar.gz
ExclusiveArch:  x86_64

BuildRequires:  cmake gcc-c++ make kernel-headers
BuildRequires:  systemd-rpm-macros desktop-file-utils
BuildRequires:  cmake(Qt6Gui) >= 6.5
BuildRequires:  cmake(Qt6Widgets) >= 6.5
BuildRequires:  cmake(Qt6DBus)
BuildRequires:  cmake(Qt6Quick) >= 6.5
BuildRequires:  cmake(LayerShellQt) >= 6.6
BuildRequires:  pkgconfig(wayland-client)
BuildRequires:  pkgconfig(libpipewire-0.3)
BuildRequires:  pkgconfig(libei-1.0) >= 1.6
BuildRequires:  pkgconfig(libsecret-1)
Requires:       nodejs(engine) >= 22.13
Requires:       systemd
Requires:       qt6-qtbase-gui
Requires:       qt6-qtsvg
Requires:       layer-shell-qt

%description
SpeakMore runs a Node.js dictation service with a native Qt 6 desktop helper.

%package local-asr
Summary:        Optional transcribe.cpp CPU and Vulkan libraries for SpeakMore
Requires:       %{name} = %{version}-%{release}

%description local-asr
Native libraries for on-device speech transcription. Models are downloaded
separately when requested.

%package follow-mode
Summary:        Optional keyboard and uinput access for SpeakMore follow mode
Requires:       %{name} = %{version}-%{release}
Requires:       systemd-udev kmod

%description follow-mode
Allow the active seat user to access keyboard events and uinput. All programs
running as that user can read keystrokes and inject input with these rules.

%prep
%autosetup

%build
cmake -S native/linux -B build/linux -DCMAKE_BUILD_TYPE=Release -DSPEAKMORE_APP_ID=%{app_id}
cmake --build build/linux --parallel 2

%install
install -d %{buildroot}%{appdir} %{buildroot}%{_bindir}
cp -r package.json bin src node_modules %{buildroot}%{appdir}/
install -Dm644 assets/icon.svg %{buildroot}%{appdir}/assets/icon.svg
install -Dm644 assets/probe.wav %{buildroot}%{appdir}/assets/probe.wav
install -Dm755 build/key-helper %{buildroot}%{appdir}/build/key-helper
ln -sr %{buildroot}%{appdir}/bin/%{name}.mjs %{buildroot}%{_bindir}/%{name}
install -Dm644 packaging/rpm/%{name}.service %{buildroot}%{_userunitdir}/%{name}.service
install -Dm644 packaging/rpm/%{name}.desktop %{buildroot}%{_datadir}/applications/%{app_id}.desktop
install -Dm644 assets/icon.svg %{buildroot}%{_datadir}/icons/hicolor/scalable/apps/%{app_id}.svg
install -Dm644 assets/tray.svg %{buildroot}%{_datadir}/icons/hicolor/scalable/apps/%{app_id}-symbolic.svg

install -Dm644 packaging/rpm/70-speakmore-follow-mode.rules %{buildroot}%{_udevrulesdir}/70-speakmore-follow-mode.rules
install -d %{buildroot}%{_modulesloaddir}
echo uinput > %{buildroot}%{_modulesloaddir}/%{name}-follow-mode.conf

%check
desktop-file-validate %{buildroot}%{_datadir}/applications/%{app_id}.desktop

%post
%systemd_user_post %{name}.service

%preun
%systemd_user_preun %{name}.service

%postun
%systemd_user_postun_with_restart %{name}.service

%post follow-mode
# uinput does not reconnect when the user plugs the keyboard back in.
udevadm control --reload >/dev/null 2>&1 || :
modprobe uinput >/dev/null 2>&1 || :
udevadm trigger --action=change --name-match=uinput >/dev/null 2>&1 || :
udevadm trigger --action=change --subsystem-match=input --property-match=ID_INPUT_KEYBOARD=1 >/dev/null 2>&1 || :

%files
%license LICENSE
%{appdir}
%exclude %{appdir}/node_modules/@transcribe-cpp
%{_bindir}/%{name}
%{_userunitdir}/%{name}.service
%{_datadir}/applications/%{app_id}.desktop
%{_datadir}/icons/hicolor/scalable/apps/%{app_id}.svg
%{_datadir}/icons/hicolor/scalable/apps/%{app_id}-symbolic.svg

%files local-asr
%{appdir}/node_modules/@transcribe-cpp

%files follow-mode
%{_udevrulesdir}/70-speakmore-follow-mode.rules
%{_modulesloaddir}/%{name}-follow-mode.conf

%changelog
* Sun Dec 20 2026 SpeakMore maintainers - 0.1.1-1
- Check on-device transcription models with a bundled audio sample (#1).
- Select dictionary terms by relevance and track hits locally (#2).
- Write text back to the window where dictation started (#3).
- Import and export dictionaries (#5).
- Introduce macOS and Windows beta builds (#6–#9, #13–#15).

* Sat Dec 19 2026 SpeakMore maintainers - 0.1.0-1
- Package the Fedora KDE service, Linux helper and optional local ASR and follow mode subpackages.
