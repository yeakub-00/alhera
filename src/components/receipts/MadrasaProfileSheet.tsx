import { useEffect, useState } from 'react';
import { AppButton, AppInput, BottomSheet } from '../ui';
import { AL_HERA_MADRASA_INFO } from '../../constants/feeParticulars';
import type { MadrasaProfile, UpdateMadrasaProfileInput } from '../../types';
import { MadrasaLogoMark } from './MadrasaLogoMark';

export interface MadrasaProfileSheetProps {
  open: boolean;
  onClose: () => void;
  institution: MadrasaProfile | null;
  isSubmitting: boolean;
  errorMessage: string | null;
  onSubmit: (input: UpdateMadrasaProfileInput) => void;
}

export function MadrasaProfileSheet({
  open,
  onClose,
  institution,
  isSubmitting,
  errorMessage,
  onSubmit,
}: MadrasaProfileSheetProps) {
  const [madrasaNameBn, setMadrasaNameBn] = useState('');
  const [madrasaTaglineBn, setMadrasaTaglineBn] = useState('');
  const [addressBn, setAddressBn] = useState('');
  const [phoneBn, setPhoneBn] = useState('');
  const [email, setEmail] = useState('');
  const [footerNoteBn, setFooterNoteBn] = useState('');

  useEffect(() => {
    if (institution && open) {
      setMadrasaNameBn(institution.madrasaNameBn);
      setMadrasaTaglineBn(institution.madrasaTaglineBn);
      setAddressBn(institution.addressBn);
      setPhoneBn(institution.phoneBn);
      setEmail(institution.email ?? '');
      setFooterNoteBn(institution.footerNoteBn);
    }
  }, [institution, open]);

  const handleSave = () => {
    onSubmit({
      madrasaNameBn,
      madrasaTaglineBn,
      addressBn,
      phoneBn,
      email: email.trim() || null,
      footerNoteBn,
    });
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="মাদ্রাসার রসিদ শিরোনাম ও ঠিকানা"
      subtitle="অ্যাডমিন সংরক্ষিত · কেবল ভবিষ্যতের নতুন রসিদে প্রযোজ্য"
      footer={
        <div className="grid grid-cols-2 gap-3">
          <AppButton variant="outline" fullWidth onClick={onClose} disabled={isSubmitting}>
            বাতিল
          </AppButton>
          <AppButton variant="primary" fullWidth isLoading={isSubmitting} onClick={handleSave}>
            সংরক্ষণ করুন
          </AppButton>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3.5 p-3.5 rounded-xl bg-[#F8FAF9] border border-[#E2E9E5]">
          <MadrasaLogoMark size="md" />
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#0F1F18] truncate">
              {madrasaNameBn || 'মাদ্রাসার নাম'}
            </p>
            <p className="text-xs text-[#687C72] mt-0.5">
              এই লোগো ও তথ্য প্রতিটি A4 এবং কম্প্যাক্ট পিডিএফ রসিদের শীর্ষে প্রদর্শিত হবে।
            </p>
          </div>
        </div>

        {errorMessage && (
          <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">
            {errorMessage}
          </div>
        )}

        <AppInput
          label="মাদ্রাসার নাম"
          value={madrasaNameBn}
          onChange={(e) => setMadrasaNameBn(e.target.value)}
          placeholder={`যেমন: ${AL_HERA_MADRASA_INFO.nameEn}`}
        />
        <AppInput
          label="উপ-শিরোনাম / শ্রেণি পরিচিতি"
          value={madrasaTaglineBn}
          onChange={(e) => setMadrasaTaglineBn(e.target.value)}
          placeholder={AL_HERA_MADRASA_INFO.taglineBn}
        />
        <AppInput
          label="মাদ্রাসার পূর্ণ ঠিকানা"
          value={addressBn}
          onChange={(e) => setAddressBn(e.target.value)}
          placeholder={AL_HERA_MADRASA_INFO.addressBn}
        />
        <AppInput
          label="অফিস মোবাইল নম্বর"
          value={phoneBn}
          onChange={(e) => setPhoneBn(e.target.value)}
          placeholder={AL_HERA_MADRASA_INFO.phoneBn}
        />
        <AppInput
          label="ইমেইল (ঐচ্ছিক)"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={AL_HERA_MADRASA_INFO.email}
        />
        <AppInput
          label="রসিদের নিচের নোট"
          value={footerNoteBn}
          onChange={(e) => setFooterNoteBn(e.target.value)}
        />
      </div>
    </BottomSheet>
  );
}
