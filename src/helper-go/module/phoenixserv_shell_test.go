package module

import (
	"bytes"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestWritePhoeniXServAtomicallyWithPowerShell(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("PowerShell provider fallback is Windows-specific")
	}
	directory := t.TempDir()
	target := filepath.Join(directory, "WindowsPowerShell", "Microsoft.PowerShell_profile.ps1")
	content := []byte("# 中文 Profile\r\n")
	if err := writePhoeniXServAtomically(target, content); err != nil {
		t.Fatal(err)
	}
	actual, err := os.ReadFile(target)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(actual, content) {
		t.Fatalf("PowerShell provider write changed bytes: %q", actual)
	}
}

func TestPowerShellProfilesTrustTheDocumentsPathWithoutTargetOwnership(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("PowerShell profiles are Windows-specific")
	}
	documents := filepath.Join(t.TempDir(), "Redirected Documents")
	manager := &ToolManager{TargetUserSID: "S-1-5-21-100-200-300-500"}
	profiles, err := manager.validatePhoeniXServPowerShellProfiles([]PhoeniXServPowerShellProfileTarget{
		{
			Edition: "windows-powershell",
			Path: filepath.Join(
				documents,
				"WindowsPowerShell",
				"Microsoft.PowerShell_profile.ps1",
			),
		},
		{
			Edition: "pwsh",
			Path:    filepath.Join(documents, "PowerShell", "Profile.ps1"),
		},
	})
	if err != nil {
		t.Fatalf("Electron's Documents path must not depend on ancestor ownership: %v", err)
	}
	if len(profiles) != 2 {
		t.Fatalf("validated profile count = %d, want 2", len(profiles))
	}
}

func TestWritePhoeniXServAtomicallyBatchWithPowerShell(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("PowerShell provider fallback is Windows-specific")
	}
	directory := t.TempDir()
	writes := []phoenixServAtomicWrite{
		{
			Path: filepath.Join(directory, "WindowsPowerShell", "Microsoft.PowerShell_profile.ps1"),
			Data: []byte("# Windows PowerShell\r\n"),
		},
		{
			Path: filepath.Join(directory, "PowerShell", "Profile.ps1"),
			Data: []byte("# PowerShell Core\r\n"),
		},
	}
	if err := writePhoeniXServAtomicallyBatchWithPowerShell(writes); err != nil {
		t.Fatal(err)
	}
	for _, write := range writes {
		actual, err := os.ReadFile(write.Path)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(actual, write.Data) {
			t.Fatalf("PowerShell batch write changed bytes for %s: %q", write.Path, actual)
		}
	}
}

func TestReconcilePhoeniXServProfileIsIdempotent(t *testing.T) {
	initial := "function prompt { 'custom' }\r\n"
	first, changed, err := reconcilePhoeniXServProfile(initial, `C:\PhoeniXServ-Data\bin\phoenixserv.ps1`)
	if err != nil {
		t.Fatal(err)
	}
	if !changed {
		t.Fatal("first integration write must add the PhoeniXServ marker block")
	}
	if !strings.Contains(first, phoenixServProfileMarkerBegin) || !strings.Contains(first, "\r\n") {
		t.Fatalf("profile block was not appended with its original line ending: %q", first)
	}
	second, changed, err := reconcilePhoeniXServProfile(first, `C:\PhoeniXServ-Data\bin\phoenixserv.ps1`)
	if err != nil {
		t.Fatal(err)
	}
	if changed || second != first {
		t.Fatal("reapplying the same PhoeniXServ profile integration must be a no-op")
	}

	updated, changed, err := reconcilePhoeniXServProfile(first, `D:\PhoeniXServ-Data\bin\phoenixserv.ps1`)
	if err != nil {
		t.Fatal(err)
	}
	if !changed || strings.Count(updated, phoenixServProfileMarkerBegin) != 1 || !strings.Contains(updated, `D:\PhoeniXServ-Data\bin\phoenixserv.ps1`) {
		t.Fatalf("profile marker block was not replaced safely: %q", updated)
	}
}

func TestPhoeniXServProfileEncodingRoundTrip(t *testing.T) {
	content := "# 中文 Profile\n"
	for _, encoding := range []phoenixServProfileEncoding{
		phoenixServProfileEncodingUTF8,
		phoenixServProfileEncodingUTF8BOM,
		phoenixServProfileEncodingUTF16LE,
		phoenixServProfileEncodingUTF16BE,
	} {
		encoded := encodePhoeniXServProfile(content, encoding)
		decoded, actualEncoding, err := decodePhoeniXServProfile(encoded)
		if err != nil {
			t.Fatalf("decodePhoeniXServProfile(%d): %v", encoding, err)
		}
		if decoded != content || actualEncoding != encoding {
			t.Fatalf("profile encoding %d did not round-trip", encoding)
		}
	}
	if !bytes.Equal(encodePhoeniXServProfile(content, phoenixServProfileEncodingUTF8BOM)[:3], []byte{0xef, 0xbb, 0xbf}) {
		t.Fatal("UTF-8 BOM was not preserved")
	}
}

func TestReconcilePhoeniXServProfileRejectsPartialMarker(t *testing.T) {
	_, _, err := reconcilePhoeniXServProfile(phoenixServProfileMarkerBegin+"\n", `C:\PhoeniXServ-Data\bin\phoenixserv.ps1`)
	if err == nil {
		t.Fatal("a partial marker block must fail instead of overwriting a profile tail")
	}
}

func TestReconcilePhoeniXServProfileRejectsExtraMarkerAfterCompleteBlock(t *testing.T) {
	block := phoenixServProfileBlock(`C:\PhoeniXServ-Data\bin\phoenixserv.ps1`, "\n")
	_, _, err := reconcilePhoeniXServProfile(block+"\n"+phoenixServProfileMarkerBegin+"\n", `C:\PhoeniXServ-Data\bin\phoenixserv.ps1`)
	if err == nil {
		t.Fatal("a complete block followed by another incomplete marker must be rejected")
	}
}

func TestReconcilePhoeniXServProfileReplacesLegacyAutoLoadBlock(t *testing.T) {
	legacy := "# PhoeniXServ Auto-Load\n. \"C:\\Old-PhoeniXServ\\bin\\phoenixserv.ps1\"\n"
	updated, changed, err := reconcilePhoeniXServProfile(legacy, `C:\PhoeniXServ-Data\bin\phoenixserv.ps1`)
	if err != nil {
		t.Fatal(err)
	}
	if !changed || strings.Contains(updated, "C:\\Old-PhoeniXServ\\bin\\phoenixserv.ps1") || strings.Count(updated, phoenixServProfileMarkerBegin) != 1 {
		t.Fatalf("legacy PhoeniXServ auto-load block was not replaced: %q", updated)
	}
}
