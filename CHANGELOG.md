# Histórico de mudanças

O que mudou para quem usa e mantém o ZernFlow. O mais novo vem primeiro.

## 30/12/2026

### Novo

- **Editar transmissão:** botão de lápis na lista, em rascunhos e agendadas, e troca de nome dentro da transmissão. Trocar só o nome não desmarca o agendamento.
- **Prévia do template:** mostra os botões e avisa quando há imagem, vídeo ou documento no topo, que o envio pela tela ainda não anexa.
- **Guia de instalação em outra conta:** `docs/instalar-do-zero.md`, `AGENTS.md` e `supabase/setup/`.

### Segurança

- **Tarefas agendadas:** o segredo delas existe só no cofre do Supabase (migration 00028). A variável `CRON_SECRET` não é mais usada. As tarefas de cada minuto só chamam o servidor quando há trabalho.

### Melhorado

- **Velocidade:** o servidor passou da Virgínia para o Oregon (`pdx1`), ao lado do banco.

## 28/12/2026

### Corrigido

- **Condição:** não diferencia mais maiúsculas nem acentos. "FEBRE" e "gravida" valem como "febre" e "grávida". (#43)

## 27/12/2026

### Novo

- **Imagem ou emoji do workspace:** escolhido em Configurações → Geral, aparece ao lado do nome do workspace e na tela de login. (#39)
- **Entrada direta no login:** o endereço principal abre a tela de login, no lugar da página de apresentação. Quem já entrou vai para o painel. (#39)
- **Publicar pelo MCP:** `flow_publish` altera e publica um fluxo que já está no ar, sem criar outro. Exige a permissão "Agir". O botão Publicar do editor usa o mesmo código. (#37)
- **Bloco Enviar mensagem com vários conteúdos:** texto, mídia, pausa, pergunta e botões no mesmo bloco, com uma saída por botão e outra para quem não responde. (#35)
- **Editor na horizontal:** o fluxo corre da esquerda para a direita, com o botão Organizar. (#34)

### Corrigido

- **Telefone certo recusado no Instagram:** a mensagem vazia que o Instagram envia junto com o número não é mais lida como resposta. (#36)
- **Número de fora com `00`:** `00351…` vale como `+351…`. (#36)
- **Botão no WhatsApp:** o toque segue a saída do botão. (#36)
- **Caixa de entrada:** mensagens enviadas não aparecem mais como recebidas. (#36)
- **Comentário fora da janela de 24 horas:** a primeira mensagem vai como resposta privada do comentário. (#35)
- **Fluxos que chamam um ao outro:** há um limite de saltos, para não rodarem sem fim. (#33)
- **Condição, resposta com IA e variações de resposta pública:** passam a fazer o que o editor mostra. (#33)
- **Canal desligado:** volta ao sincronizar, se a conta estiver saudável. (#33)

### Atenção ao atualizar

- O código dos botões mudou de `zf:` para `znf:`. (#36)
- Ao publicar um fluxo que já está no ar, uma regra desligada na aba Crescimento continua desligada. (#37)

### Problemas conhecidos

- Os modelos prontos de fluxo guardam o texto em `data.text`, que o motor não lê: confira os textos antes de publicar.
- O botão Testar e `flow_simulate` não reconhecem gatilhos de comentário.
