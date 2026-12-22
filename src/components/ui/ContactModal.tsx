"use client";

import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from './dialog';
import { Button } from './button';
import { Input } from './input';
import { Loader2, Send, Mail } from 'lucide-react';
import { bffPost } from '@/lib/bff-client';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';

interface ContactModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function ContactModal({ open, onOpenChange }: ContactModalProps) {
  const { t } = useAuth();
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const handleSend = async () => {
    if (!message.trim()) {
      toast.error(t('contact_message_required'));
      return;
    }

    setSending(true);
    try {
      await bffPost('/api/contact', {
        subject: subject.trim() || t('contact_default_subject'),
        message: message.trim(),
      });
      toast.success(t('contact_sent_success'));
      setSubject('');
      setMessage('');
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err.message || t('contact_send_failed'));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-1">
            <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
              <Mail className="w-4 h-4 text-blue-600" />
            </div>
            <DialogTitle>{t('contact_modal_title')}</DialogTitle>
          </div>
          <DialogDescription>
            {t('contact_modal_desc')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500">{t('contact_subject_label')}</label>
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={t('contact_subject_placeholder')}
              maxLength={100}
              className="min-h-[44px]"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-500">{t('contact_message_label')}</label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t('contact_message_placeholder')}
              rows={5}
              maxLength={2000}
              className="w-full resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-sm outline-none focus:ring-2 focus:ring-blue-500 placeholder:text-slate-400"
            />
            <span className="text-[10px] text-slate-400">{message.length}/2000</span>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <DialogClose render={<Button variant="outline" className="min-h-[44px] h-11" />}>
            {t('cancel')}
          </DialogClose>
          <Button
            onClick={handleSend}
            disabled={sending || !message.trim()}
            className="min-h-[44px] h-11 bg-blue-600 hover:bg-blue-700 text-white"
          >
            {sending ? (
              <Loader2 className="w-4 h-4 animate-spin mr-1" />
            ) : (
              <Send className="w-4 h-4 mr-1" />
            )}
            {sending ? t('contact_sending') : t('contact_send_btn')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
