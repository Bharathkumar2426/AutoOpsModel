import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Bot, ChevronDown, ChevronRight, FileText, Loader2, Send, Sparkles, User } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { normalizeApiError } from '@/services/apiClient';
import { autopilotService } from '@/services/autopilotService';
import type { CopilotResponse } from '@/types/autopilot';

const QUICK_PROMPTS = [
  'What does this project do?',
  'What are the top security threats?',
  'How fast is my website?',
  'Were any errors detected in logs?',
];

function cleanAnswerText(raw: string): string {
  return raw.replace(/\*\*/g, '').replace(/`/g, '');
}

export function ProjectCopilotPanel({ projectId }: { projectId: string }) {
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState<CopilotResponse[]>([]);
  const [openSources, setOpenSources] = useState<Record<number, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  const askMutation = useMutation({
    mutationFn: (q: string) => autopilotService.askCopilot(projectId, q),
    onSuccess: (res) => {
      setError(null);
      setQuestion('');
      setMessages((prev) => [...prev, res]);
    },
    onError: (err) => setError(normalizeApiError(err).message),
  });

  const handleAsk = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    askMutation.mutate(trimmed);
  };

  return (
    <Card className="flex flex-col overflow-hidden">
      <CardHeader className="border-b border-border/60 bg-surface-muted/30">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-primary" />
              AutoOps AI Assistant
            </CardTitle>
            <CardDescription>
              Conversational RAG copilot — ask anything about your codebase, website, security, or performance.
            </CardDescription>
          </div>
          <Badge variant="primary">Hybrid RAG Chat</Badge>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4 p-4 text-xs">
        {/* Chat Thread */}
        <div className="flex min-h-[280px] max-h-[420px] flex-col gap-4 overflow-y-auto rounded-lg border border-border/50 bg-background/40 p-4">
          {messages.length === 0 ? (
            <div className="my-auto flex flex-col items-center justify-center gap-3 py-8 text-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/15 text-primary">
                <Bot className="h-6 w-6" />
              </div>
              <div>
                <p className="text-sm font-semibold">How can I help with your project today?</p>
                <p className="mt-1 text-foreground-muted">
                  Ask a question below or pick one of the suggested prompts.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                {QUICK_PROMPTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handleAsk(p)}
                    className="rounded-full border border-border bg-surface px-3 py-1.5 text-[11px] font-medium transition hover:border-primary/60 hover:bg-primary/10"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((item, idx) => {
              const showSources = openSources[idx] ?? false;
              return (
                <div key={`${item.question}-${idx}`} className="space-y-3">
                  {/* User Message Bubble */}
                  <div className="flex items-start justify-end gap-2.5">
                    <div className="max-w-[80%] rounded-2xl rounded-tr-sm bg-primary px-3.5 py-2 text-primary-foreground shadow-sm">
                      {item.question}
                    </div>
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/20 text-primary">
                      <User className="h-4 w-4" />
                    </div>
                  </div>

                  {/* AI Assistant Message Bubble */}
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
                      <Bot className="h-4 w-4" />
                    </div>
                    <div className="max-w-[85%] space-y-2 rounded-2xl rounded-tl-sm border border-border/60 bg-surface px-4 py-3 shadow-sm">
                      <div className="whitespace-pre-line leading-relaxed text-foreground">
                        {cleanAnswerText(item.answer)}
                      </div>

                      {item.citations.length > 0 ? (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenSources((prev) => ({ ...prev, [idx]: !showSources }))
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background/60 px-2 py-1 text-[11px] font-medium text-foreground-muted hover:text-foreground"
                          >
                            {showSources ? (
                              <ChevronDown className="h-3 w-3" />
                            ) : (
                              <ChevronRight className="h-3 w-3" />
                            )}
                            <FileText className="h-3 w-3" />
                            <span>View Sources ({item.citations.length})</span>
                          </button>
                          {showSources ? (
                            <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                              {item.citations.map((c, cIdx) => (
                                <div
                                  key={`${c.source}-${cIdx}`}
                                  className="rounded border border-border/50 bg-background/70 p-2 font-mono text-[10px]"
                                >
                                  <div className="truncate font-semibold text-primary">
                                    {c.source}
                                  </div>
                                  <div className="mt-0.5 line-clamp-2 text-foreground-muted">
                                    {c.excerpt}
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })
          )}

          {askMutation.isPending ? (
            <div className="flex items-center gap-2 text-foreground-muted">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              <span>Searching project files &amp; telemetry...</span>
            </div>
          ) : null}
        </div>

        {error ? (
          <div className="rounded border border-danger/40 bg-danger/10 p-2 text-danger">{error}</div>
        ) : null}

        {/* Chat Input Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAsk(question);
          }}
          className="flex items-center gap-2"
        >
          <Input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Message AutoOps AI Assistant..."
            className="flex-1"
          />
          <Button type="submit" disabled={askMutation.isPending || !question.trim()}>
            {askMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Send
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
