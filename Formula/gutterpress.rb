class Gutterpress < Formula
  desc "Convert Markdown and CSS into print-ready PDFs"
  homepage "https://github.com/dimm-city/gutterpress"
  version "0.11.31"
  license "MPL-2.0"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/dimm-city/gutterpress/releases/download/v0.11.31/gutterpress-cli-macos-arm64"
      sha256 "7fd8a7ce04d301d83c12ca08bddb47e84ee21bce979ae39a6077dd268ccb5cab"
    else
      url "https://github.com/dimm-city/gutterpress/releases/download/v0.11.31/gutterpress-cli-macos-x64"
      sha256 "089390c0ac3fbade28d46d8acfe682860c80cba9f7517119b77cd6f3013d19b5"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "https://github.com/dimm-city/gutterpress/releases/download/v0.11.31/gutterpress-cli-linux-arm64"
      sha256 "787a83f7528f8cbc3b45392ed38b35a8524f6ca790f58ca440c998492170b0db"
    else
      url "https://github.com/dimm-city/gutterpress/releases/download/v0.11.31/gutterpress-cli-linux-x64"
      sha256 "8cf279148509cc4410c2afc67b8a565dcd7efb9cfd5da122a9e4b7a46f29f1dc"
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
