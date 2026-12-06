class Gutterpress < Formula
  desc "Convert Markdown and CSS into print-ready PDFs"
  homepage "https://github.com/dimm-city/gutterpress"
  version "0.11.30"
  license "MPL-2.0"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/dimm-city/gutterpress/releases/download/v0.11.30/gutterpress-cli-macos-arm64"
      sha256 "a0387c588b8a94f30edeb764b7835b0f2ca7acc4ce6e8b24878ac2e774a3501d"
    else
      url "https://github.com/dimm-city/gutterpress/releases/download/v0.11.30/gutterpress-cli-macos-x64"
      sha256 "40c3b1c1bba75f64730b81e03f2ba259ce2a2c8217f86d353e57b2f157f223e8"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "https://github.com/dimm-city/gutterpress/releases/download/v0.11.30/gutterpress-cli-linux-arm64"
      sha256 "8ee7e3746d7b877579751d813511953ccab10382d19fecfd5e8ba76d67840417"
    else
      url "https://github.com/dimm-city/gutterpress/releases/download/v0.11.30/gutterpress-cli-linux-x64"
      sha256 "4804011657ab5992bc10a592b204d1077e3e524d9d6acbee5ff73f26fda99190"
    end
  end

  def install
    artifact = Dir["gutterpress-cli-*"].first
    odie "gutterpress release artifact is missing" unless artifact
    chmod 0755, artifact
    bin.install artifact => "gutterpress"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/gutterpress --version")
  end
end
