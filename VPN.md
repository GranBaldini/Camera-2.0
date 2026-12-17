# Servidor Linux com VPN privada

[Voltar ao README](README.md) · [Alternativa Android](ANDROID.md)

Neste cenário, o roteador tem permissão para manter uma VPN com o servidor e encaminhar tráfego entre o túnel e a câmera. O PC de casa pode ser desligado porque o gravador e a conexão continuam ativos em outros equipamentos.

## Confira a capacidade do roteador

Procure **cliente WireGuard**, **VPN site a site** ou outra opção com rotas entre redes e controle de acesso. Uma opção chamada apenas *VPN pass-through* permite que outro aparelho estabeleça o túnel. Sozinha, ela não mantém essa conexão. Um cliente que só manda a navegação da casa para um provedor de VPN também pode ser insuficiente.

Se precisar pedir ajuda à operadora, pergunte se o equipamento consegue **iniciar e manter um túnel até seu servidor e permitir que o servidor alcance um único dispositivo da LAN**. Não peça redirecionamento de portas para a câmera. Se o roteador não oferecer esse recurso, use o [Android](ANDROID.md) ou um gravador Linux na mesma rede.

## Exemplo de topologia com WireGuard

Suponha que o servidor seja o ponto de entrada da VPN e que o roteador inicie a conexão de saída. O endereço do túnel e a rede doméstica devem ser distintos das outras redes do servidor. Os campos entre sinais de menor e maior são marcadores. Substitua-os apenas em arquivos privados, fora do Git.

| Componente | Configuração esperada |
| --- | --- |
| Servidor | WireGuard ativo no boot. Só a porta UDP da VPN precisa receber tráfego dos pares para o túnel. Restrinja também o acesso administrativo. |
| Roteador | Par persistente que inicia a conexão com o servidor. Rota de retorno da câmera até o servidor por esse túnel. |
| Câmera | IPv4 reservado no DHCP e gateway da LAN correto. |
| Firewall | Permitir do IP do gravador pela VPN até a câmera apenas TCP 8899 e 554 e respectivas respostas. Bloquear o restante do túnel para a LAN. |

Gere um par de chaves em cada ponta conforme o [guia oficial do WireGuard](https://www.wireguard.com/quickstart/). Troque apenas as chaves públicas. Estes trechos mostram o relacionamento entre pares. A sintaxe do roteador depende do fabricante.

**No servidor**, trecho para uma interface dedicada, por exemplo `wg-camera`.

```ini
[Interface]
Address = <IP_VPN_SERVIDOR>/32
PrivateKey = <CHAVE_PRIVADA_DO_SERVIDOR>
ListenPort = <PORTA_UDP_DA_VPN>

[Peer]
PublicKey = <CHAVE_PUBLICA_DO_ROTEADOR>
AllowedIPs = <IP_VPN_ROTEADOR>/32, <IP_PRIVADO_DA_CAMERA>/32
```

**No roteador**, configuração equivalente do cliente.

```ini
[Interface]
Address = <IP_VPN_ROTEADOR>/32
PrivateKey = <CHAVE_PRIVADA_DO_ROTEADOR>

[Peer]
PublicKey = <CHAVE_PUBLICA_DO_SERVIDOR>
Endpoint = <NOME_DO_SERVIDOR>:<PORTA_UDP_DA_VPN>
AllowedIPs = <IP_VPN_SERVIDOR>/32
PersistentKeepalive = 25
```

O roteador precisa encaminhar os pacotes recebidos da VPN para a LAN. Se a câmera usar outro gateway, configure a rota de retorno nesse gateway ou uma tradução de origem restrita no roteador VPN. Não anuncie toda a LAN. Não altere a rota padrão da casa.

## Verifique antes de cadastrar

1. Confira a negociação recente no painel do roteador ou com `sudo wg show wg-camera latest-handshakes` no servidor. Não compartilhe a saída.
2. No servidor, substitua o valor de exemplo na variável e confira a interface escolhida.

```sh
CAMERA_IP='<IP_PRIVADO_DA_CAMERA>'
ip route get "$CAMERA_IP"
```

O resultado deve conter `dev wg-camera` ou o nome real do túnel. Se aparecer a interface comum da hospedagem, pare e corrija a rota. No firewall do servidor, impeça tráfego para o IP da câmera por interfaces diferentes da VPN, inclusive quando o túnel cair. O gravador aceita endereços privados, mas só o sistema operacional sabe por qual interface eles saem.

3. Siga a [instalação no servidor](README.md#instalação). Use o IPv4 da câmera na LAN, sem endereço público nem redirecionamento. A assinatura de eventos e o vídeo são conexões iniciadas pelo gravador.
4. Habilite a VPN no boot nas duas pontas e o serviço de usuário no servidor. Valide um novo envio com o [PC desligado](README.md#teste-com-o-pc-desligado).

## Se preferir Tailscale

Um [roteador de sub-rede](https://tailscale.com/docs/features/subnet-routers) compatível pode anunciar apenas a rota da câmera com máscara `/32`. Aprove a rota, restrinja a política ao gravador e às duas portas TCP e confirme que o Linux aceita a rota. O equipamento de casa que anuncia a rota deve permanecer ligado. Instalar o cliente apenas no servidor não cria acesso à câmera.

## Limites

Uma queda da internet residencial interrompe a captura remota. Se a prioridade for continuar gravando sem internet, escolha o gravador dentro de casa com fila local. Uma VM pode consumir armazenamento e tráfego cobrados pelo provedor. Confira as regras do plano antes de criar recursos.
