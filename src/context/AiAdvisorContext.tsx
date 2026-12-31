import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { AiLanguage, AiModelChoice, AiStatusResponse } from '../types/ai.js';

interface AiAdvisorContextType {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  language: AiLanguage;
  setLanguage: (lang: AiLanguage) => void;
  modelChoice: AiModelChoice;
  setModelChoice: (model: AiModelChoice) => void;
  status: AiStatusResponse | null;
  refreshStatus: () => Promise<void>;
}

const AiAdvisorContext = createContext<AiAdvisorContextType | undefined>(undefined);

export const AiAdvisorProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [language, setLanguage] = useState<AiLanguage>('en');
  const [modelChoice, setModelChoice] = useState<AiModelChoice>('auto');
  const [status, setStatus] = useState<AiStatusResponse | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/status');
      if (res.ok) {
        const data: AiStatusResponse = await res.json();
        setStatus(data);
      }
    } catch {
      // Non-blocking — widget degrades cleanly to rule-based grounded fallback
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const value = useMemo<AiAdvisorContextType>(
    () => ({
      isOpen,
      setIsOpen,
      language,
      setLanguage,
      modelChoice,
      setModelChoice,
      status,
      refreshStatus,
    }),
    [isOpen, language, modelChoice, status, refreshStatus]
  );

  return <AiAdvisorContext.Provider value={value}>{children}</AiAdvisorContext.Provider>;
};

export const useAiAdvisor = () => {
  const ctx = useContext(AiAdvisorContext);
  if (!ctx) {
    throw new Error('useAiAdvisor must be used within an AiAdvisorProvider');
  }
  return ctx;
};
