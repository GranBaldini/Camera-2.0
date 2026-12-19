# Câmera 2.1 · Guia de segurança

[Instalação](README.md#instalação) · [Servidor com VPN](VPN.md) · [Android](ANDROID.md)

## Antes de migrar

Mantenha o gravador atual em execução enquanto testa uma cópia independente com `npm test` e `npm run test:video`. Os testes usam respostas simuladas, vídeo sintético, loopback e pastas temporárias. Não precisam das credenciais da instalação real.

1. Guarde a configuração e os clipes atuais em local privado. Confira se não há envios pendentes.
2. Configure a nova pasta do OneDrive e confira o acesso antes de desativar a conexão antiga. Não compartilhe pastas de estado ou de fila entre as versões.
3. Use apenas um monitor por câmera. Faça a troca em uma janela de manutenção. Mudar a senha no aparelho pode interromper imediatamente os clientes anteriores.
4. Confirme a identidade, o clipe de teste e a reprodução de um arquivo novo no OneDrive. Em caso de falha, volte à instalação anterior se ela ainda for compatível. A 2.1 não remove vídeos da versão anterior.

Arquivos de configuração da 2.0 sem os novos campos preservam o comportamento antigo, com `sem-login` e `rclone`. Para novas instalações, o exemplo indica `digest` e `pasta`. Não há alteração automática de senha, firewall, VPN, permissões da Microsoft ou firmware.

## Login da câmera

Use `"autenticacao": "digest"` para câmeras compatíveis com **ONVIF WS-Security UsernameToken PasswordDigest** e **RTSP Digest**. Confira hora e fuso da câmera e sincronize o relógio do gravador. Crie um usuário de visualização com acesso a eventos e vídeo, se o firmware permitir. Use senha exclusiva.

Crie o diretório privado `estado` dentro da instalação. No Linux, macOS ou Termux, execute `umask 077`, `mkdir -p estado` e `chmod 700 estado`. Com um editor local, crie `estado/acesso.local.json` contendo um objeto JSON com duas propriedades de texto chamadas `usuario` e `senha`. Não passe esses valores na linha de comando. Aplique `chmod 600 estado/acesso.local.json`. No Windows, restrinja as permissões NTFS da pasta à conta do gravador e aos administradores confiáveis. A senha fica em texto local, fora dos arquivos públicos. Não use uma pasta de trabalho sincronizada.

- O monitor envia um novo [UsernameToken](https://docs.oasis-open.org/wss/v1.1/wss-v1.1-spec-os-UsernameTokenProfile.pdf) por chamada SOAP. As requisições HTTP não seguem redirecionamentos.
- O FFmpeg recebe pela entrada padrão uma URL temporária de loopback com identificador aleatório. A ponte se conecta ao IPv4 privado configurado na porta RTSP, recusa respostas de redirecionamento e limita os endereços de controle do vídeo. Ela só aceita RTP intercalado em TCP.
- Em modo autenticado, o servidor RTSP precisa pedir [Digest](https://www.rfc-editor.org/rfc/rfc7616) até o DESCRIBE. São aceitos MD5 ou SHA-256, sem qop ou com auth. Não há tentativa de Basic ou troca automática para o modo sem login. Um aparelho que usa outro método, uma porta diferente ou outra estrutura de trilhas pode ser incompatível.
- Login não criptografa o vídeo. Restrinja o acesso por firewall, use uma rede isolada ou VPN e nunca encaminhe as portas da câmera para a internet. A verificação de série ajuda a identificar troca de aparelho, mas não autentica criptograficamente o servidor.

Para um dispositivo que já atende sem login, existe `"autenticacao": "sem-login"`. Use apenas em rede isolada e confiável. Evite desabilitar uma proteção existente para adaptar o aparelho ao cliente. O endereço RTSP informado pelo firmware pode conter dados privados. Nunca publique o retorno bruto da câmera.

## OneDrive com uma pasta por aplicativo

Use `"oneDrive": "pasta"` para **OneDrive pessoal**. Este modo usa a [pasta de aplicativo do Microsoft Graph](https://learn.microsoft.com/en-us/graph/onedrive-sharepoint-appfolder) e não recorre ao rclone se a autorização falhar. O código pede `Files.ReadWrite.AppFolder` e `offline_access`. Recusa permissões adicionais na resposta de autorização.

1. No [Microsoft Entra](https://entra.microsoft.com/), registre um aplicativo próprio para contas pessoais da Microsoft. Use um registro novo, exclusivo para esta instalação. Se não tiver permissão para registrar um aplicativo, não use um identificador fornecido por desconhecidos.
2. Em Autenticação, habilite [fluxos de cliente público](https://learn.microsoft.com/en-us/entra/identity-platform/scenario-desktop-app-registration). Em Permissões de API, escolha Microsoft Graph e a permissão delegada `Files.ReadWrite.AppFolder`. Remova permissões desnecessárias, inclusive User.Read se tiver vindo por padrão. Não gere segredo do cliente.
3. Copie o ID do aplicativo e rode `node pasta.cjs SEU_ID_DE_APLICATIVO` no terminal interativo da conta do gravador. Use apenas o código temporário gerado por você em [microsoft.com/devicelogin](https://microsoft.com/devicelogin). Confira o aplicativo e o escopo antes de aceitar. [Como funciona o login por dispositivo](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-device-code).
4. Rode `node onedrive.cjs`. Depois de iniciar o monitor, confira um novo MP4 na pasta do aplicativo no OneDrive, geralmente em Aplicativos ou Apps. O nome vem do registro na Microsoft.

O token de renovação fica em `.camera21/onedrive.local.json` no diretório pessoal da conta do sistema. Proteja esse arquivo como uma senha. Use um perfil de sistema separado por instalação. **A nova autorização não revoga acessos antigos.** Só remova permissões do rclone depois de verificar outras integrações e concluir a migração.

O gravador envia um MP4 de até 100 MiB por vez com política de conflito `fail`. Antes de mover o original para confirmados, consulta o arquivo na pasta e compara tamanho e SHA-256 após baixar os bytes. Um arquivo pré-existente só é aceito quando coincide. Um link de download temporário não recebe o token do Graph. Em falha, a cópia permanece na fila.

**Limites do modo pasta** · A cota geral do OneDrive e a rotação automática estão desativadas nesse modo. Monitore o armazenamento local. Ao chegar ao limite de 2 GB, guarde os registros importantes e libere espaço para que a gravação prossiga. O modo `rclone` mantém as opções antigas de rotação e requer acesso mais amplo. O fluxo Microsoft foi testado com respostas simuladas e precisa de validação com a sua conta.

## Publicação segura

O projeto usa uma lista fechada de arquivos. Para instalar verificações locais em um clone normal com Git e Node, revise `seguranca.cjs` e execute os comandos abaixo.

```sh
npm run proteger
npm run auditar
```

O primeiro instala os hooks `pre-commit` e `pre-push` neste clone, sem sobrescrever hooks diferentes. O segundo verifica o índice do Git, isto é, o conteúdo preparado por `git add`. O envio pelo Git verifica os commits e árvores das branches, exige e-mail de privacidade do GitHub ou do próprio GitHub e recusa tags. Configure a identidade Git local com um nome público e o endereço noreply da sua conta. Para novos arquivos públicos, revise tanto `.gitignore` quanto a lista em `seguranca.cjs`.

Os filtros detectam padrões comuns de credenciais, dados pessoais, caminhos de usuário e endereços IPv4. São uma ajuda para a revisão manual. Não detectam todo segredo e não se aplicam a uploads no navegador, integrações pela API ou outros clones sem os hooks. Revise também mensagens, nomes de autoria e anexos.

## Painel e relatos de problemas

Abra `Painel.html` somente como arquivo local. A página recusa carregar o estado por HTTP, mas não impede que um servidor de arquivos exponha outras pastas. Não sirva a instalação na web. Para relatar uma falha, informe a versão, o tipo de conexão e o sintoma. Use dados sintéticos. Não anexe vídeos reais, logs completos, links de download ou capturas do aplicativo.
