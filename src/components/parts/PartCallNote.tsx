import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { OrderChatButton } from '@/components/OrderChatButton';
import { useAddComment } from '@/hooks/useTimeline';

/**
 * הערה על הקריאה מעמוד הרכש (עידן 01/12/2026). נכתבת לשיחה של הקריאה, כמו "הערה לקריאה"
 * בכרטיס של המשרד: עמי ואבירם רואים אותה שם, והטכנאי רואה את ההערה האחרונה באדום בכרטיס.
 */
export function PartCallNote({ serviceCallId, customerName, city }: { serviceCallId: string; customerName: string; city?: string | null }) {
  const [text, setText] = useState('');
  const add = useAddComment({ kind: 'service', id: serviceCallId });
  const save = () =>
    add.mutate(
      { content: text.trim(), mentions: [] },
      { onSuccess: () => { setText(''); toast.success('ההערה נשמרה בשיחה של הקריאה'); } },
    );

  return (
    <div className="mt-3 space-y-1.5">
      <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
        הערה על הקריאה
        <OrderChatButton order={{ id: serviceCallId, customerName, city: city ?? undefined, kind: 'service' }} />
      </div>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={2}
        placeholder="מה לרשום על הקריאה (נשמר בשיחה של הקריאה)"
        className="text-sm"
      />
      {text.trim() && (
        <Button size="sm" onClick={save} disabled={add.isPending} className="gap-1.5">
          {add.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          שמירת הערה
        </Button>
      )}
    </div>
  );
}
