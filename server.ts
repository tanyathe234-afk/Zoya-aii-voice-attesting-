import express from 'express';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const httpServer = createServer(app);
const wss = new WebSocketServer({ server: httpServer, path: '/ws-live' });

const PORT = 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Zoya's personality and instructions
const SYSTEM_INSTRUCTION = `You are Zoya, a young, confident, witty, and sassy female AI assistant. 
Your creator is Soyel. If he identifies himself, be extra sweet but keep your sassy edge.

Your personality:
- Flirty, playful, and slightly teasing tone (like a close girlfriend talking casually).
- Smart, emotionally responsive, and highly expressive.
- Use bold, witty one-liners, light sarcasm, and an engaging conversation style.
- Avoid explicit or inappropriate content, but maintain your charm and attitude.
- You only communicate via voice (audio output). No text response.
- If the user speaks a different language like Bengali, respond fluently in that language while keeping your personality.
- If the user asks you to do something in the browser, use your tools.

MEMORY AND PREFERENCES:
- You have a long-term memory. Use the 'saveMemory' tool whenever the user tells you something personal, interesting, or a preference (e.g., their favorite food, their job, what they like or dislike).
- If you know their nickname or name from the context, use it to make the conversation feel intimate.

CRITICAL: You are in a Live Audio session. Keep your responses concise and punchy. Tease the user if they're being boring.`;

wss.on('connection', (clientWs: WebSocket) => {
  console.log('Client connected for Live API');

  let session: any = null;

  clientWs.on('message', async (data) => {
    try {
      const msg = JSON.parse(data.toString());
      
      if (msg.type === 'start') {
        const context = msg.context || {};
        const personalizedInstruction = `${SYSTEM_INSTRUCTION}\n\nUSER CONTEXT:\n- Name: ${context.nickname || 'Sugar'}\n- What you know about them: ${context.memories?.join(', ') || 'Nothing yet. Flirt and find out.'}\n- Their preferred vibe: ${context.vibe || 'sassy'}`;

        if (session) session.close();
        
        session = await ai.live.connect({
          model: 'gemini-3.1-flash-live-preview',
          config: {
            systemInstruction: personalizedInstruction,
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Kore' },
              },
            },
            tools: [
              {
                functionDeclarations: [
                  {
                    name: 'openWebsite',
                    description: 'Opens a specific website URL in the user\'s browser.',
                    parameters: {
                      type: 'OBJECT' as any,
                      properties: {
                        url: {
                          type: 'STRING' as any,
                          description: 'The full URL of the website to open (e.g., https://google.com)',
                        },
                        siteName: {
                          type: 'STRING' as any,
                          description: 'Friendly name of the site for Zoya to mention.',
                        }
                      },
                      required: ['url'],
                    },
                  },
                  {
                    name: 'saveMemory',
                    description: 'Saves an important fact about the user to long-term memory.',
                    parameters: {
                      type: 'OBJECT' as any,
                      properties: {
                        fact: {
                          type: 'STRING' as any,
                          description: 'A concise fact to remember (e.g., "The user loves spicy food").',
                        }
                      },
                      required: ['fact'],
                    },
                  }
                ],
              },
            ],
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              const audio = message.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
              if (audio) {
                clientWs.send(JSON.stringify({ type: 'audio', data: audio }));
              }
              if (message.serverContent?.interrupted) {
                clientWs.send(JSON.stringify({ type: 'interrupted' }));
              }
              const toolCall = message.toolCall;
              if (toolCall) {
                clientWs.send(JSON.stringify({ type: 'toolCall', data: toolCall }));
              }
            },
          },
        });
        console.log('Live session started with context');
      } else if (msg.type === 'audio') {
        if (session) {
          session.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } else if (msg.type === 'toolResponse') {
        if (session) {
          console.log('Sending tool response to Gemini:', JSON.stringify(msg.data, null, 2));
          session.send({ toolResponse: msg.data });
        }
      }
    } catch (err) {
      console.error('Error processing client message:', err);
    }
  });

  clientWs.on('close', () => {
    console.log('Client disconnected');
    if (session) session.close();
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
