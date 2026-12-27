# Meet, Zoom e Teams: o que funciona e o que depende de terceiros

Pesquisado em dezembro de 2026, na documentação oficial de cada empresa.

| Onde | O clone entra sozinho? | Situação |
| --- | --- | --- |
| **Sala CVS** | Sim. Você manda um link; os convidados abrem no celular ou no computador, sem instalar nada | Funciona e foi testado |
| **Google Meet** | Não há caminho oficial. A API de mídia do Meet era uma prévia para desenvolvedores, foi encerrada e não aceita inscrições. Ela também não enviava áudio nem vídeo | Bloqueado pelo Google |
| **Zoom** | Só com aplicativo aprovado no Zoom e, em reunião de outra conta, com uma pessoa autorizada presente (exigência desde 2 de março de 2026) | Bloqueado por credencial e aprovação do Zoom |
| **Teams** | Só com conta Azure: robô de mídia em servidor Windows ou Azure Communication Services (cobrado por participante e por minuto) | Bloqueado por conta paga na Microsoft |

## As alternativas que estão prontas no sistema

**1. Sala CVS (recomendada).** No agendamento, deixe o link em branco. O sistema cria a sala e devolve o convite.

**2. Levar o clone para a reunião (sem custo).** Alguém que já esteja na reunião, num computador com Chrome ou Edge:

1. abre a reunião ao vivo no app e toca em “Levar para a reunião”;
2. escolhe a aba do Meet, Zoom ou Teams e marca “compartilhar áudio”, para o clone ouvir;
3. na reunião, compartilha a aba do clone com o som ligado.

**3. Serviço de ponte (entra sozinho pelo link).** Um robô de terceiros entra na reunião e usa a página do clone como câmera e microfone.
O sistema já conversa com dois:

- [Attendee](https://github.com/attendee-labs/attendee): pode rodar no seu servidor. Licença Elastic 2.0, que não permite revendê-lo como serviço gerenciado.
- [Recall.ai](https://docs.recall.ai/docs/stream-media): pago por hora de uso.

Para ligar, preencha `PONTE_TIPO`, `PONTE_URL`, `PONTE_CHAVE` e `PONTE_PLATAFORMAS` no motor. Os pedidos foram escritos conforme a
documentação e testados contra um servidor de imitação. **Nunca foram testados numa reunião real**, porque não há conta em nenhum dos dois.

O app nunca diz que o clone “vai entrar sozinho” numa plataforma sem ponte configurada: ele avisa antes de confirmar.

## Fontes

- Meet: <https://developers.google.com/workspace/meet/release-notes>
- Zoom: <https://developers.zoom.us/docs/meeting-sdk/obf-faq/>
- Teams: <https://learn.microsoft.com/en-us/microsoftteams/platform/bots/calls-and-meetings/requirements-considerations-application-hosted-media-bots> e <https://learn.microsoft.com/en-us/azure/communication-services/concepts/interop/guest/overview>
