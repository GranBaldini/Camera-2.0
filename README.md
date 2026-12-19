# Câmera 2.1

**Atualização de segurança da Câmera 2.0** · [Como configurar o login, limitar o OneDrive e revisar o que vai para o Git](SEGURANCA.md)

| O que mudou | Como usar |
| --- | --- |
| Login ONVIF e RTSP | Use `digest` em câmeras compatíveis e guarde as credenciais fora do Git. |
| Acesso à nuvem | Use `pasta` para autorizar só a pasta do aplicativo. A integração anterior com rclone continua disponível. |
| Controle de destino | A ponte RTSP local interrompe redirecionamentos. O painel só carrega dados como arquivo local. |
| Privacidade na publicação | `npm run proteger` instala verificações locais para commits e envios pelo Git. |

> **Já usa a 2.0?** Leia o [roteiro de migração](SEGURANCA.md#antes-de-migrar) antes de trocar a instalação. Atualizar os arquivos não altera as permissões da conta nem ativa senha no aparelho.

**Grave por movimento no OneDrive com o PC de casa desligado.** A câmera avisa quando algo se move. Um gravador em um servidor Linux acessa o vídeo por uma VPN privada, salva um clipe de 20 segundos e confere o arquivo enviado. No celular, você abre o OneDrive e assiste.

[Servidor e VPN](VPN.md) · [Android antigo](ANDROID.md) · [Instalação](#instalação) · [Teste com o PC desligado](#teste-com-o-pc-desligado) · [Problemas comuns](#problemas-comuns)

```mermaid
flowchart LR
    subgraph Casa
        C["Câmera A28"] --- R["Roteador com VPN"]
    end
    R <-->|"Túnel privado"| S["Gravador Linux"]
    S -->|"MP4 verificado"| D["OneDrive pessoal"]
    D --> M["Celular"]
```

> **O que precisa ficar ligado?** A câmera, a rede e um equipamento que execute o gravador. No desenho acima, a operadora já liberou o recurso necessário e o roteador mantém a VPN sozinho. Essa é uma condição de instalação. Se o túnel depende do PC, ele cai junto com o PC.

## Escolha onde gravar

| Onde roda o gravador | O que precisa estar disponível | PC de casa |
| --- | --- | --- |
| [Servidor Linux com VPN](VPN.md) | Servidor ligado e rota privada até a câmera pelo roteador | Desligado |
| [Android antigo com Termux](ANDROID.md) | Aparelho compatível, na mesma rede, com o app em segundo plano | Desligado |
| Mini PC, Raspberry Pi ou NAS com Linux | Acesso ao terminal e aos programas abaixo, na rede da câmera | Desligado |
| Windows, Linux ou macOS no PC | Computador acordado enquanto monitora | Ligado |

Pode sair **sem mensalidade adicional** se você já tiver o equipamento ou uma máquina virtual dentro da franquia gratuita e espaço no OneDrive. Confira limites de armazenamento, tráfego, disponibilidade e energia. Um servidor remoto armazena temporariamente as imagens, então use um ambiente em que você confie.

**Validação desta distribuição** · Os testes reproduzem login ONVIF e RTSP Digest, queda de rede, troca de identidade, vídeo H.264 sintético, cópia local com rclone e respostas simuladas do Graph. Valide o login no seu firmware e o envio na sua conta antes de migrar. A instalação por VPN e a alternativa Android precisam ser validadas no ambiente de destino. Não há garantia de funcionamento com qualquer modelo de câmera ou roteador.

## Antes de instalar

O código foi escrito para a **A28 iCSee X6S-WEQ-H**, com conexão NVR/PC e detecção de movimento ativas. Variações de firmware podem usar outros perfis e métodos de autenticação.

- ONVIF em TCP `8899`, serviços de dispositivo, mídia e eventos PullPoint. O evento precisa indicar `Motion` com `State` ou `IsMotion` ativo.
- RTSP em TCP `554`, perfil `000`, vídeo sem áudio. A taxa de referência é 12 quadros por segundo. Ajuste o campo `fps` à câmera.
- [Configure o login da câmera](SEGURANCA.md#login-da-câmera) antes de cadastrar. O modo `digest` requer suporte a UsernameToken no ONVIF e Digest no RTSP. Use `sem-login` somente se o dispositivo já operar assim em uma rede isolada.
- Reserve o IPv4 da câmera no DHCP do roteador. O programa consulta apenas o endereço privado configurado. Não usa descoberta por broadcast nem exige IP público em casa.
- Não encaminhe portas da câmera, não use DMZ e não publique a pasta do painel. Confira também UPnP e acesso remoto do fabricante, que o projeto não administra.

## Instalação

Execute os comandos **na máquina que ficará gravando**. Para a opção principal, [prepare a rota privada primeiro](VPN.md). Em um dispositivo Linux da mesma rede, pule a VPN. No Android, comece [aqui](ANDROID.md).

Para executar todos os testes, instale [Node.js 22 ou superior](https://nodejs.org/), [FFmpeg e FFprobe](https://ffmpeg.org/download.html), [rclone](https://rclone.org/downloads/) recente e Git. Deixe os executáveis no PATH. Para o teste RTSP, o FFmpeg precisa de libx264. O modo pasta não usa rclone. O gravador básico usa os módulos do Node e funciona sem `npm install`.

```sh
git clone https://github.com/GranBaldini/Camera-2.0.git
cd Camera-2.0
node --version
ffmpeg -version
ffprobe -version
rclone version
npm test
npm run test:video
```

O primeiro teste usa respostas simuladas. O segundo cria um MP4 temporário, verifica uma cópia local, testa conflito de arquivos e grava um fluxo H.264 de uma câmera simulada. Nenhum deles precisa da sua câmera ou conta Microsoft.

### 1. Cadastre a câmera

No Linux, macOS ou Termux, use `cp camera.exemplo.json camera.local.json`. No PowerShell, use `Copy-Item camera.exemplo.json camera.local.json`. Abra **apenas a cópia local** e preencha `ip` com o endereço privado da câmera, sem protocolo ou porta. Confira `fps` e mantenha as duas opções de rotação em `false`.

Confira também `autenticacao` e `oneDrive` no [guia de segurança](SEGURANCA.md). Em uma rede confiável, confirme o aparelho no roteador e rode um comando por vez.

```sh
node camera.cjs cadastrar
node camera.cjs
node gravar.cjs
node movimento.cjs --teste
```

1. O cadastro salva um resumo SHA-256 do número de série em `estado/identidade`. Isso ajuda a perceber trocas de aparelho. A confiança inicial depende da sua conferência.
2. Faça um movimento diante da câmera durante a consulta de eventos de aproximadamente 15 segundos.
3. Confira se o vídeo de seis segundos em `clipes/` abre e tem velocidade normal.
4. Passe novamente diante da câmera durante o teste de cerca de 42 segundos. Confira o MP4 de 20 segundos. Esses testes ficam locais.

### 2. Conecte o OneDrive pessoal

**Opção recomendada para novas instalações** · Com `"oneDrive": "pasta"`, siga o [passo a passo de autorização da pasta do aplicativo](SEGURANCA.md#onedrive-com-uma-pasta-por-aplicativo). Depois avance para os dois comandos no fim desta seção. Este modo não consulta a cota geral nem exclui clipes automaticamente.

**Opção compatível com a versão 2.0** · Para `"oneDrive": "rclone"`, execute `rclone config` como o mesmo usuário que vai iniciar o gravador. Se possível, use uma conta dedicada.

1. Crie uma conexão chamada **`camera2`** do tipo `onedrive`. Não sobrescreva uma conexão existente.
2. Nas opções avançadas, defina `access_scopes` exatamente como `Files.ReadWrite offline_access` antes de autorizar. O acesso de escrita pode alcançar outros arquivos da conta. O gravador usa a pasta `Camera-A28-Clipes`.
3. Autorize no navegador. Para um servidor sem interface gráfica, escolha `n` na pergunta sobre navegador e siga o [procedimento oficial do rclone](https://rclone.org/remote_setup/). Trate o resultado da autorização como uma senha.
4. Escolha o OneDrive pessoal, confirme a unidade e salve. Confira as [opções do OneDrive](https://rclone.org/onedrive/) se o menu da sua versão for diferente.

```sh
node onedrive.cjs
node movimento.cjs --onedrive
```

O primeiro comando verifica a pasta do aplicativo ou consulta a cota no modo rclone. Com o monitor rodando, provoque um movimento e procure **Clipes verificados** no terminal. Pare com `Ctrl+C` antes de habilitar um serviço. Para gravar continuamente por eventos só no disco, use `node movimento.cjs`. Os clipes desse modo não entram na fila automaticamente.

### 3. Deixe o gravador rodando

Em Linux com systemd, clone em `~/Camera-2.0` e use a unidade de usuário incluída. Confira se Node, FFmpeg e rclone estão no PATH do serviço. A última linha de configuração permite que ele continue sem uma sessão aberta.

```sh
mkdir -p ~/.config/systemd/user
cp camera2.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now camera2.service
loginctl enable-linger "$USER"
systemctl --user status camera2.service
journalctl --user -u camera2.service -n 30
```

Para parar, use `systemctl --user stop camera2.service`. Para desativar também a inicialização automática, use `systemctl --user disable --now camera2.service`. Rode apenas um monitor por câmera.

## Teste com o PC desligado

- [ ] Veja um primeiro clipe no OneDrive e anote o horário. Encerre a sessão do servidor.
- [ ] Desligue o PC de casa. Aguarde um minuto e passe diante da câmera.
- [ ] Pelo celular, procure na **pasta do aplicativo** ou em **Camera-A28-Clipes** no modo rclone um arquivo criado depois do desligamento. Abra o vídeo e confirme que mostra esse movimento.
- [ ] Reinicie o equipamento gravador em um momento seguro e repita o teste para confirmar a inicialização automática.

Se o Wi-Fi cair, o monitor tenta assinar os eventos de novo a cada dez segundos após a falha. A câmera precisa voltar à rede por conta própria. O gravador não recupera eventos perdidos durante a desconexão. Se apenas o envio falhar, os clipes já salvos ficam na fila para nova tentativa.

## Painel e armazenamento

Abra [Painel.html](Painel.html) **como arquivo local** no equipamento com os clipes e a pasta `estado/`. O painel mostra a última atualização, o espaço disponível, a fila e os filtros por data e categoria. Os horários aparecem no fuso de Brasília. A página do GitHub exibe o código. Em um servidor remoto, o caminho mais simples para assistir é o app do OneDrive.

| Pasta local | Conteúdo |
| --- | --- |
| `clipes/` | Testes e gravações em modo local |
| `clipes/pendentes-onedrive/` | MP4 aguardando confirmação |
| `clipes/confirmados/` | Cópias verificadas por SHA-256 no modo pasta ou por [rclone check --download](https://rclone.org/commands/rclone_check/) |
| `estado/` | Identidade, índice, status e classificações |

A verificação baixa o conteúdo de volta para comparação e consome tráfego. O programa pausa novas gravações ao atingir 2 GB de vídeos locais ou se houver menos de 1 GB livre no disco. No modo rclone, o alerta de nuvem dispara abaixo de 150 MiB.

**Exclusão automática desligada por padrão.** Guarde uma cópia separada do que for importante. No modo rclone, quem optar pela rotação pode alterar separadamente `rotacaoLocal` e `rotacaoOneDrive` para `true`. A primeira permite remover cópias locais ao atingir 2 GB. A segunda permite remover clipes da nuvem abaixo de 150 MiB livres. Só entram clipes registrados e verificados há mais de sete dias, com nova conferência do hash remoto. Se nenhum arquivo for elegível, libere espaço manualmente. Arquivos removidos da nuvem podem continuar ocupando espaço na lixeira.

<details>
<summary><strong>Opcional · Identificar pessoas e veículos</strong></summary>

Em um computador ou servidor compatível com ONNX Runtime, execute `npm install --no-save --package-lock=false onnxruntime-node@1.31.1`. Baixe o [YOLOX-Tiny oficial](https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_tiny.onnx) e salve como `bin/yolox_tiny.onnx`. O código confere o SHA-256 antes de usar o modelo. Consulte a [origem e licença dos pesos](https://github.com/Megvii-BaseDetection/YOLOX).

A classificação local acontece depois da confirmação do envio. Os recortes foram ajustados para a imagem da A28. Teste o enquadramento e o consumo de memória no seu hardware. Etiquetas são estimativas e nunca decidem se um vídeo será gravado ou enviado.

</details>

## Problemas comuns

| Sintoma | O que conferir |
| --- | --- |
| Só funciona com o PC ligado | Local do processo Node e equipamento que mantém a VPN. Faça o teste com o PC desligado. |
| Falha ONVIF ou ausência de eventos | NVR/PC, detecção de movimento, perfil, autenticação, rota privada e porta 8899. |
| Identidade divergente | Confira a reserva DHCP. Para uma troca intencional, pare o monitor, guarde a identidade anterior fora do projeto e cadastre o novo dispositivo. |
| Vídeo acelerado, incompleto ou sem reprodução | FPS, RTSP por TCP, versão do FFmpeg e suporte do player ao codec. Tente abrir o MP4 em um player local compatível. |
| Fila parada | Conta pessoal, escopos, cota, rede e conflito de nome no destino. O envio não sobrescreve arquivos diferentes. |
| Serviço falha depois do logout | Confira o linger, o PATH, a pasta de trabalho e a conta que autorizou o envio. |

## Privacidade

O `.gitignore` usa uma lista de arquivos permitidos. Nunca envie `camera.local.json`, `estado/`, `clipes/`, arquivos do rclone, URLs RTSP, chaves da VPN ou capturas reais. Ao abrir uma issue, descreva o sintoma e a versão do firmware. Retire identificadores, endereços e segredos dos exemplos. Use o sistema apenas onde você tem autorização para gravar.
