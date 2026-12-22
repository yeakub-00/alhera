import { useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Calendar,
  Edit3,
  History,
  Phone,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { AppButton, AppCard, BottomSheet, StatusText } from '../ui';
import { calculateNetMonthlyFeePaisa } from '../../services/financeEngine';
import type { StudentFeeConfig, StudentStatus } from '../../types';
import { formatBDT, toBengaliDigits } from '../../utils/currency';
import { formatShortDateBn } from '../../utils/dates';
import { STUDENT_STATUS_LABELS } from '../../validation/studentSchema';

const STATUS_TONE: Record<StudentStatus, 'success' | 'warning' | 'neutral'> = {
  active: 'success',
  inactive: 'warning',
  transferred: 'neutral',
};

export interface StudentDetailSheetProps {
  student: StudentFeeConfig | null;
  canManage: boolean;
  isActionPending: boolean;
  actionError: string | null;
  onClose: () => void;
  onEdit: (student: StudentFeeConfig) => void;
  onToggleArchive: (student: StudentFeeConfig, archive: boolean) => void;
  onDelete: (student: StudentFeeConfig) => void;
  onOpenFeeHistory?: (student: StudentFeeConfig) => void;
}

export function StudentDetailSheet({
  student,
  canManage,
  isActionPending,
  actionError,
  onClose,
  onEdit,
  onToggleArchive,
  onDelete,
  onOpenFeeHistory,
}: StudentDetailSheetProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
  }, [student?.id]);

  if (!student) return null;

  const netPayablePaisa = calculateNetMonthlyFeePaisa(student);
  const hasHistory = Boolean(student.hasFinancialHistory);

  const handleClose = () => {
    setConfirmDelete(false);
    onClose();
  };

  return (
    <BottomSheet
      open={Boolean(student)}
      onClose={handleClose}
      title={student.fullNameBn}
      subtitle={`আইডি: ${student.studentCode} · ${student.classNameBn}${
        student.sectionNameBn ? ` (${student.sectionNameBn})` : ''
      }`}
      footer={
        canManage ? (
          <div className="space-y-2.5">
            {confirmDelete ? (
              <div className="space-y-2.5">
                <p className="text-xs font-medium text-[#B91C1C]">
                  নিশ্চিত করুন: এই শিক্ষার্থীর কোনো আর্থিক ইতিহাস নেই। আপনি কি স্থায়ীভাবে মুছে ফেলতে চান?
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <AppButton
                    variant="outline"
                    fullWidth
                    disabled={isActionPending}
                    onClick={() => setConfirmDelete(false)}
                  >
                    বাতিল
                  </AppButton>
                  <AppButton
                    variant="danger"
                    fullWidth
                    isLoading={isActionPending}
                    onClick={() => onDelete(student)}
                  >
                    হ্যাঁ, মুছে ফেলুন
                  </AppButton>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2.5">
                <AppButton
                  variant="primary"
                  className="flex-1"
                  leftIcon={<Edit3 className="h-4 w-4" />}
                  disabled={isActionPending}
                  onClick={() => onEdit(student)}
                >
                  সম্পাদনা
                </AppButton>
                <AppButton
                  variant="outline"
                  className="flex-1"
                  isLoading={isActionPending}
                  leftIcon={
                    student.isArchived ? (
                      <ArchiveRestore className="h-4 w-4" />
                    ) : (
                      <Archive className="h-4 w-4" />
                    )
                  }
                  onClick={() => onToggleArchive(student, !student.isArchived)}
                >
                  {student.isArchived ? 'পুনরুদ্ধার' : 'আর্কাইভ'}
                </AppButton>
                {!hasHistory && (
                  <AppButton
                    variant="danger"
                    disabled={isActionPending}
                    leftIcon={<Trash2 className="h-4 w-4" />}
                    onClick={() => setConfirmDelete(true)}
                  >
                    মুছুন
                  </AppButton>
                )}
              </div>
            )}
          </div>
        ) : (
          <AppButton fullWidth variant="outline" onClick={handleClose}>
            বন্ধ করুন
          </AppButton>
        )
      }
    >
      <div className="space-y-4">
        {actionError && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
          >
            {actionError}
          </div>
        )}

        {/* Primary Identity Grid */}
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div className="p-3.5 rounded-xl bg-[#F2F6F4]">
            <p className="text-xs text-[#687C72]">পিতার নাম</p>
            <p className="mt-1 font-semibold text-[#0F1F18]">{student.fatherNameBn}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-[#F2F6F4]">
            <p className="text-xs text-[#687C72]">বর্তমান অবস্থা</p>
            <div className="mt-1.5">
              {student.isArchived ? (
                <StatusText tone="neutral" label="আর্কাইভকৃত" />
              ) : (
                <StatusText
                  tone={STATUS_TONE[student.status]}
                  label={STUDENT_STATUS_LABELS[student.status]}
                />
              )}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-[#F2F6F4]">
            <p className="text-xs text-[#687C72]">পিতা বা মাতার মোবাইল</p>
            <a
              href={`tel:${student.guardianPhone}`}
              className="mt-1 inline-flex items-center gap-1.5 font-semibold text-[#0B5D3B] hover:underline tabular-nums-bn"
            >
              <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{toBengaliDigits(student.guardianPhone)}</span>
            </a>
          </div>
          <div className="p-3.5 rounded-xl bg-[#F2F6F4]">
            <p className="text-xs text-[#687C72]">ভর্তির তারিখ</p>
            <p className="mt-1 inline-flex items-center gap-1.5 font-semibold text-[#0F1F18]">
              <Calendar className="h-3.5 w-3.5 text-[#687C72] shrink-0" aria-hidden="true" />
              <span>{formatShortDateBn(student.admissionDate)}</span>
            </p>
          </div>
        </div>

        {/* Custom Fee Breakdown */}
        <AppCard className="p-4 space-y-2.5 text-sm">
          <p className="text-xs font-bold text-[#687C72]">
            নির্ধারিত মাসিক ফি কাঠামো ({student.isResidential ? 'আবাসিক' : 'অনাবাসিক'})
          </p>
          <div className="flex justify-between">
            <span className="text-[#44594F]">মাসিক বেতন</span>
            <span className="font-semibold tabular-nums-bn">
              {formatBDT(student.customMonthlyFeePaisa)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#44594F]">আবাসিক ও খাবার ফি</span>
            <span className="font-semibold tabular-nums-bn">
              {formatBDT(student.customBoardingFeePaisa)}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-[#44594F]">বিশেষ ছাড় / বৃত্তি</span>
            <span className="font-semibold text-[#0B5D3B] tabular-nums-bn">
              - {formatBDT(student.waiverPaisa)}
            </span>
          </div>
          <div className="h-px bg-[#E2E9E5]" />
          <div className="flex justify-between text-base font-bold text-[#0F1F18]">
            <span>নিট মাসিক প্রাপ্য</span>
            <span className="tabular-nums-bn">{formatBDT(netPayablePaisa)}</span>
          </div>
          {onOpenFeeHistory && (
            <div className="pt-2">
              <AppButton
                variant="secondary"
                fullWidth
                leftIcon={<History className="h-4 w-4" />}
                onClick={() => onOpenFeeHistory(student)}
              >
                ফি ইতিহাস ও নির্ধারিত হার দেখুন
              </AppButton>
            </div>
          )}
        </AppCard>

        {/* Financial History Deletion Protection Notice */}
        {hasHistory && (
          <AppCard variant="subtle" className="p-3.5 flex items-start gap-2.5">
            <ShieldAlert className="h-4 w-4 text-[#0B5D3B] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-xs text-[#44594F] leading-relaxed">
              হিসাব থাকায় এই শিক্ষার্থীকে মুছে ফেলা যাবে না; প্রয়োজনে আর্কাইভ করুন।
            </p>
          </AppCard>
        )}
      </div>
    </BottomSheet>
  );
}
