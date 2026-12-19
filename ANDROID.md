# Android antigo como gravador

[Voltar ao README](README.md) · [Servidor com VPN](VPN.md)

O aparelho fica no Wi-Fi da câmera, recebe os eventos e envia os clipes ao OneDrive. O PC pode ficar desligado. Não é preciso abrir portas no roteador.

**Alternativa experimental.** Use um aparelho atualizado que suporte o Termux e os pacotes abaixo. O Android e alguns fabricantes podem encerrar processos em segundo plano. Teste antes de confiar no aparelho como gravador permanente.

## Prepare o ambiente

1. Instale o [Termux de uma fonte oficial](https://github.com/termux/termux-app#installation). Para iniciar automaticamente, instale também o [Termux:Boot](https://github.com/termux/termux-boot) da mesma origem e abra o complemento uma vez.
2. Use o armazenamento privado do Termux. Evite pastas públicas, compartilhadas ou sincronizadas pelo celular.
3. No terminal do aplicativo, confira a disponibilidade dos pacotes.

```sh
pkg update
pkg install git nodejs-lts ffmpeg rclone nano
cd "$HOME"
git clone https://github.com/GranBaldini/Camera-2.0.git
cd Camera-2.0
node --version
ffprobe -version
rclone version
node --test testes.cjs
node teste-video.cjs
cp camera.exemplo.json camera.local.json
nano camera.local.json
```

Se o Node for anterior ao 22 ou algum pacote não estiver disponível para a arquitetura do aparelho, prefira um Linux compatível. Deixe a IA opcional desligada neste primeiro teste.

## Faça o primeiro envio

Continue no [cadastro da câmera](README.md#1-cadastre-a-câmera) e na configuração do OneDrive. No [modo pasta](SEGURANCA.md), faça o login por código de dispositivo. Para o modo rclone, use o navegador se ele conseguir retornar ao aplicativo. Depois, com o monitor parado, rode no Termux os comandos abaixo.

```sh
termux-wake-lock
node movimento.cjs --onedrive
```

Confira se há clipes novos com a tela bloqueada por pelo menos meia hora e o PC desligado. Teste também após perder e recuperar o Wi-Fi. Se o aparelho encerrar o processo, confira as restrições de bateria do aplicativo. O bloqueio de suspensão aumenta o consumo e não garante que o Android mantenha o processo.

## Início após reiniciar

Pare o monitor com `Ctrl+C`. No Termux, crie um script para o complemento de inicialização.

```sh
mkdir -p ~/.termux/boot
cat > ~/.termux/boot/camera2 <<'EOF'
#!/data/data/com.termux/files/usr/bin/sh
umask 077
termux-wake-lock
cd "$HOME/Camera-2.0" || exit 1
exec node movimento.cjs --onedrive
EOF
chmod 700 ~/.termux/boot/camera2
```

Reinicie, desbloqueie o aparelho e verifique outro clipe pelo OneDrive. Para parar o processo em segundo plano, execute `touch ~/Camera-2.0/parar.sinal`. Aguarde o fim do envio e rode `termux-wake-unlock`. Mova o script para fora de `~/.termux/boot/` se não quiser iniciar no próximo boot.

Monitore espaço livre, temperatura e estado da bateria. Se o aparelho não se mantiver estável, prefira um NAS ou mini PC com Linux.
