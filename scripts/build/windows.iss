[Setup]
AppId=io.github.warrn666.VoiceInput
AppName=SpeakMore
AppVersion={#Version}
DefaultDirName={localappdata}\Programs\SpeakMore
PrivilegesRequired=lowest
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
MinVersion=10.0
OutputBaseFilename=SpeakMore-{#Version}-x64-setup
Compression=lzma2
SolidCompression=yes
DisableProgramGroupPage=yes
Uninstallable=yes

[Files]
Source: "{#SourceRoot}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\SpeakMore"; Filename: "{app}\node.exe"; Parameters: """{app}\bin\speakmore.mjs"" --desktop"; WorkingDir: "{app}"; Flags: runminimized

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueName: "SpeakMore"; Flags: dontcreatekey uninsdeletevalue
