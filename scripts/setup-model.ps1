# Install the pinned Windows x64 inference runtime and weights in this checkout only.
$ErrorActionPreference = "Stop"
$directory = Join-Path (Split-Path $PSScriptRoot -Parent) '.models'
New-Item -ItemType Directory -Force $directory | Out-Null
function Get-VerifiedArtifact($Name,$Url,$Sha) {
  $target=Join-Path $directory $Name
  if (!(Test-Path -LiteralPath $target)) {
    curl.exe --fail --location --retry 3 -o $target $Url
    if ($LASTEXITCODE -ne 0) { throw "Download failed for $Name" }
  }
  if ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne $Sha) {
    throw "Unverified download $target. Check the file before replacing it."
  }
}
Get-VerifiedArtifact 'qwen.gguf' 'https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/a06e946bb6b655725eafa393f4a9745d460374c9/Qwen3-4B-Instruct-2507-Q4_K_M.gguf' '3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597'
Get-VerifiedArtifact 'llama.zip' 'https://github.com/ggml-org/llama.cpp/releases/download/b13435/llama-b13435-bin-win-vulkan-x64.zip' '3944d9c22ea564b768eff65086dd701686912b9d4c4f88306dff6fe9c35fffc4'
Expand-Archive -LiteralPath (Join-Path $directory 'llama.zip') -DestinationPath (Join-Path $directory 'llama') -Force
