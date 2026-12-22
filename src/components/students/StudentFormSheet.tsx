import { useEffect, useMemo, useState, type ClipboardEvent } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Plus, Trash2 } from 'lucide-react';
import {
  AppButton,
  AppInput,
  BottomSheet,
  CurrencyInput,
  SegmentedControl,
} from '../ui';
import type { StudentCreatePayload, StudentFeeConfig } from '../../types';
import {
  bdtToPaisa,
  normalizeNumericInput,
  paisaToBdt,
  toBengaliDigits,
} from '../../utils/currency';
import {
  bulkStudentRowSchema,
  MADRASA_CLASSES,
  studentFormSchema,
  type StudentFormInput,
  type StudentFormValidated,
} from '../../validation/studentSchema';

type FormEntryMode = 'single' | 'bulk';

const ENTRY_MODE_OPTIONS: readonly { value: FormEntryMode; label: string }[] = [
  { value: 'single', label: 'একজন শিক্ষার্থী' },
  { value: 'bulk', label: 'একসাথে অনেকজন' },
];

const CLASS_SUGGESTED_FEES: Readonly<Record<string, string>> = {
  প্লে: '300',
  নার্সারি: '350',
  '১ম শ্রেণি': '400',
  '২য় শ্রেণি': '450',
  '৩য় শ্রেণি': '500',
  '৪র্থ শ্রেণি': '550',
  '৫ম শ্রেণি': '600',
  '৬ষ্ঠ শ্রেণি': '700',
  '৭ম শ্রেণি': '750',
  '৮ম শ্রেণি': '800',
  '৯ম শ্রেণি': '900',
  '১০ম শ্রেণি (দাখিল)': '1000',
};

interface BulkStudentDraftRow {
  readonly id: string;
  readonly fullNameBn: string;
  readonly fatherNameBn: string;
  readonly guardianPhone: string;
  readonly monthlyFeeInput: string;
  readonly classNameBn: string;
}

function createEmptyBulkRow(defaultClass: string, defaultFee: string): BulkStudentDraftRow {
  return {
    id: `row-${Math.random().toString(36).slice(2, 10)}`,
    fullNameBn: '',
    fatherNameBn: '',
    guardianPhone: '',
    monthlyFeeInput: defaultFee,
    classNameBn: defaultClass,
  };
}

function isRowTouched(row: BulkStudentDraftRow): boolean {
  return Boolean(
    row.fullNameBn.trim() ||
      row.fatherNameBn.trim() ||
      row.guardianPhone.trim()
  );
}

export interface StudentFormSheetProps {
  open: boolean;
  editingStudent: StudentFeeConfig | null;
  isSubmitting: boolean;
  submitError: string | null;
  onClose: () => void;
  onSubmitPayload: (payload: StudentCreatePayload) => void;
  onSubmitBulkPayloads?: (payloads: StudentCreatePayload[]) => Promise<void> | void;
}

export function StudentFormSheet({
  open,
  editingStudent,
  isSubmitting,
  submitError,
  onClose,
  onSubmitPayload,
  onSubmitBulkPayloads,
}: StudentFormSheetProps) {
  const isEdit = Boolean(editingStudent);
  const [entryMode, setEntryMode] = useState<FormEntryMode>('single');

  // Bulk multi-row state
  const [bulkDefaultClass, setBulkDefaultClass] = useState<string>(MADRASA_CLASSES[0]);
  const [bulkDefaultFee, setBulkDefaultFee] = useState<string>(
    CLASS_SUGGESTED_FEES[MADRASA_CLASSES[0]] ?? '500'
  );
  const [bulkRows, setBulkRows] = useState<BulkStudentDraftRow[]>(() =>
    Array.from({ length: 5 }, () =>
      createEmptyBulkRow(MADRASA_CLASSES[0], CLASS_SUGGESTED_FEES[MADRASA_CLASSES[0]] ?? '500')
    )
  );
  const [bulkErrorsById, setBulkErrorsById] = useState<Record<string, string>>({});
  const [bulkBannerError, setBulkBannerError] = useState<string | null>(null);

  const classOptions = useMemo(() => {
    const list: string[] = [...MADRASA_CLASSES];
    if (editingStudent?.classNameBn && !list.includes(editingStudent.classNameBn)) {
      list.unshift(editingStudent.classNameBn);
    }
    return list;
  }, [editingStudent?.classNameBn]);

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<StudentFormInput, unknown, StudentFormValidated>({
    resolver: zodResolver(studentFormSchema),
    defaultValues: {
      fullNameBn: '',
      fatherNameBn: '',
      guardianPhone: '',
      classNameBn: MADRASA_CLASSES[0],
      sectionNameBn: '',
      admissionDate: new Date().toISOString().slice(0, 10),
      status: 'active',
      isResidential: false,
      customMonthlyFeeInput: CLASS_SUGGESTED_FEES[MADRASA_CLASSES[0]] ?? '300',
      customBoardingFeeInput: '0',
      waiverInput: '0',
    },
  });

  useEffect(() => {
    if (!open) return;

    setBulkErrorsById({});
    setBulkBannerError(null);

    if (editingStudent) {
      setEntryMode('single');
      reset({
        fullNameBn: editingStudent.fullNameBn,
        fatherNameBn: editingStudent.fatherNameBn,
        guardianPhone: editingStudent.guardianPhone,
        classNameBn: editingStudent.classNameBn,
        sectionNameBn: editingStudent.sectionNameBn,
        admissionDate: editingStudent.admissionDate,
        status: editingStudent.status,
        isResidential: editingStudent.isResidential,
        customMonthlyFeeInput: String(paisaToBdt(editingStudent.customMonthlyFeePaisa)),
        customBoardingFeeInput: String(paisaToBdt(editingStudent.customBoardingFeePaisa)),
        waiverInput: String(paisaToBdt(editingStudent.waiverPaisa)),
      });
    } else {
      const defCls = MADRASA_CLASSES[0];
      const defFee = CLASS_SUGGESTED_FEES[defCls] ?? '300';
      reset({
        fullNameBn: '',
        fatherNameBn: '',
        guardianPhone: '',
        classNameBn: defCls,
        sectionNameBn: '',
        admissionDate: new Date().toISOString().slice(0, 10),
        status: 'active',
        isResidential: false,
        customMonthlyFeeInput: defFee,
        customBoardingFeeInput: '0',
        waiverInput: '0',
      });
      setBulkDefaultClass(defCls);
      setBulkDefaultFee(defFee);
      setBulkRows(Array.from({ length: 5 }, () => createEmptyBulkRow(defCls, defFee)));
    }
  }, [open, editingStudent, reset]);

  const handleValidSingleSubmit = (validated: StudentFormValidated) => {
    const todayIso = new Date().toISOString().slice(0, 10);
    onSubmitPayload({
      fullNameBn: validated.fullNameBn,
      fatherNameBn: validated.fatherNameBn,
      guardianPhone: validated.guardianPhone,
      classNameBn: validated.classNameBn,
      sectionNameBn: editingStudent ? editingStudent.sectionNameBn : '',
      admissionDate: editingStudent ? editingStudent.admissionDate : todayIso,
      status: editingStudent ? editingStudent.status : 'active',
      isResidential: editingStudent ? editingStudent.isResidential : false,
      customMonthlyFeePaisa: bdtToPaisa(Number(validated.customMonthlyFeeInput)),
      customBoardingFeePaisa: editingStudent ? editingStudent.customBoardingFeePaisa : 0,
      waiverPaisa: editingStudent ? editingStudent.waiverPaisa : 0,
    });
  };

  const handleBulkDefaultClassChange = (nextClass: string) => {
    const prevSuggested = CLASS_SUGGESTED_FEES[bulkDefaultClass] ?? '';
    const nextSuggested = CLASS_SUGGESTED_FEES[nextClass] ?? bulkDefaultFee;
    setBulkDefaultClass(nextClass);
    if (!bulkDefaultFee || bulkDefaultFee === prevSuggested) {
      setBulkDefaultFee(nextSuggested);
    }
    setBulkRows((prev) =>
      prev.map((row) =>
        isRowTouched(row)
          ? row
          : {
              ...row,
              classNameBn: nextClass,
              monthlyFeeInput:
                !row.monthlyFeeInput || row.monthlyFeeInput === prevSuggested
                  ? nextSuggested
                  : row.monthlyFeeInput,
            }
      )
    );
  };

  const handleBulkDefaultFeeChange = (nextFee: string) => {
    setBulkDefaultFee(nextFee);
    setBulkRows((prev) =>
      prev.map((row) =>
        isRowTouched(row)
          ? row
          : {
              ...row,
              monthlyFeeInput: nextFee,
            }
      )
    );
  };

  const updateBulkRow = (rowId: string, patch: Partial<BulkStudentDraftRow>) => {
    setBulkRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, ...patch } : r)));
    if (bulkErrorsById[rowId]) {
      setBulkErrorsById((prev) => {
        const copy = { ...prev };
        delete copy[rowId];
        return copy;
      });
    }
    setBulkBannerError(null);
  };

  const addMoreBulkRows = (count: number) => {
    setBulkRows((prev) => [
      ...prev,
      ...Array.from({ length: count }, () =>
        createEmptyBulkRow(bulkDefaultClass, bulkDefaultFee)
      ),
    ]);
  };

  const removeBulkRow = (rowId: string) => {
    setBulkRows((prev) => {
      if (prev.length <= 1) {
        return [createEmptyBulkRow(bulkDefaultClass, bulkDefaultFee)];
      }
      return prev.filter((r) => r.id !== rowId);
    });
  };

  const handleTablePaste = (rowIndex: number, event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text/plain');
    if (!pasted || (!pasted.includes('\n') && !pasted.includes('\t'))) {
      return;
    }

    event.preventDefault();
    const lines = pasted
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length === 0) return;

    const parsedDrafts: BulkStudentDraftRow[] = lines.map((line) => {
      const cols = line.includes('\t')
        ? line.split('\t').map((c) => c.trim())
        : line.split(',').map((c) => c.trim());

      // Supports either: [Name, Father, Phone, Fee, Class] OR [Name, Phone, Fee]
      const col0 = cols[0] ?? '';
      const col1 = cols[1] ?? '';
      const col2 = cols[2] ?? '';
      const col3 = cols[3] ?? '';
      const col4 = cols[4] ?? '';

      const col1LooksLikePhone = /^(\+?88)?0?1[3-9]\d{8}$/.test(
        normalizeNumericInput(col1).replace(/[\s\-().]/g, '')
      );

      if (col1LooksLikePhone) {
        return {
          id: `row-${Math.random().toString(36).slice(2, 10)}`,
          fullNameBn: col0,
          fatherNameBn: '',
          guardianPhone: col1,
          monthlyFeeInput: col2 || bulkDefaultFee,
          classNameBn: col3 || bulkDefaultClass,
        };
      }

      return {
        id: `row-${Math.random().toString(36).slice(2, 10)}`,
        fullNameBn: col0,
        fatherNameBn: col1,
        guardianPhone: col2,
        monthlyFeeInput: col3 || bulkDefaultFee,
        classNameBn: col4 || bulkDefaultClass,
      };
    });

    setBulkRows((prev) => {
      const next = [...prev];
      while (next.length < rowIndex + parsedDrafts.length) {
        next.push(createEmptyBulkRow(bulkDefaultClass, bulkDefaultFee));
      }
      parsedDrafts.forEach((draft, offset) => {
        next[rowIndex + offset] = draft;
      });
      return next;
    });
    setBulkBannerError(null);
  };

  const touchedBulkRows = useMemo(() => bulkRows.filter(isRowTouched), [bulkRows]);

  const handleBulkSave = async () => {
    setBulkBannerError(null);
    if (touchedBulkRows.length === 0) {
      setBulkBannerError('কমপক্ষে একজন শিক্ষার্থীর নাম ও মোবাইল নম্বর লিখুন।');
      return;
    }

    const rowErrors: Record<string, string> = {};
    const validPayloads: StudentCreatePayload[] = [];
    const todayIso = new Date().toISOString().slice(0, 10);

    for (const row of touchedBulkRows) {
      const parsed = bulkStudentRowSchema.safeParse({
        fullNameBn: row.fullNameBn,
        fatherNameBn: row.fatherNameBn,
        guardianPhone: row.guardianPhone,
        classNameBn: row.classNameBn || bulkDefaultClass,
        customMonthlyFeeInput: row.monthlyFeeInput || bulkDefaultFee || '0',
      });

      if (!parsed.success) {
        rowErrors[row.id] = parsed.error.issues[0]?.message ?? 'তথ্য সঠিক নয়';
      } else {
        validPayloads.push({
          fullNameBn: parsed.data.fullNameBn,
          fatherNameBn: parsed.data.fatherNameBn || 'অভিভাবক',
          guardianPhone: parsed.data.guardianPhone,
          classNameBn: parsed.data.classNameBn,
          sectionNameBn: '',
          admissionDate: todayIso,
          status: 'active',
          isResidential: false,
          customMonthlyFeePaisa: bdtToPaisa(Number(parsed.data.customMonthlyFeeInput)),
          customBoardingFeePaisa: 0,
          waiverPaisa: 0,
        });
      }
    }

    if (Object.keys(rowErrors).length > 0) {
      setBulkErrorsById(rowErrors);
      setBulkBannerError('লাল চিহ্নিত সারির নাম বা মোবাইল নম্বর ঠিক করে আবার চেষ্টা করুন।');
      return;
    }

    if (onSubmitBulkPayloads) {
      await onSubmitBulkPayloads(validPayloads);
    }
  };

  const activeError = entryMode === 'bulk' ? submitError ?? bulkBannerError : submitError;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={isEdit ? 'শিক্ষার্থীর তথ্য সম্পাদনা' : 'নতুন শিক্ষার্থী যোগ করুন'}
      subtitle={
        editingStudent
          ? `শিক্ষার্থী আইডি: ${editingStudent.studentCode}`
          : 'শুধু নাম, পিতার নাম, পিতা/মাতার নম্বর ও মাসিক বেতন দিন'
      }
      footer={
        entryMode === 'bulk' && !isEdit ? (
          <div className="grid grid-cols-2 gap-3">
            <AppButton variant="outline" fullWidth onClick={onClose} disabled={isSubmitting}>
              বাতিল
            </AppButton>
            <AppButton
              fullWidth
              isLoading={isSubmitting}
              disabled={touchedBulkRows.length === 0}
              onClick={() => void handleBulkSave()}
            >
              {touchedBulkRows.length > 0
                ? `${toBengaliDigits(touchedBulkRows.length)} জন সংরক্ষণ করুন`
                : 'সব শিক্ষার্থী সংরক্ষণ করুন'}
            </AppButton>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <AppButton variant="outline" fullWidth onClick={onClose} disabled={isSubmitting}>
              বাতিল
            </AppButton>
            <AppButton
              type="submit"
              form="student-crud-form"
              fullWidth
              isLoading={isSubmitting}
            >
              {isEdit ? 'পরিবর্তন সংরক্ষণ করুন' : 'সংরক্ষণ করুন'}
            </AppButton>
          </div>
        )
      }
    >
      <div className="space-y-4">
        {!isEdit && (
          <SegmentedControl
            ariaLabel="শিক্ষার্থী যোগ করার ধরন"
            options={ENTRY_MODE_OPTIONS}
            value={entryMode}
            onChange={(val) => {
              setBulkBannerError(null);
              setEntryMode(val);
            }}
            className="w-full justify-between"
          />
        )}

        {activeError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{activeError}</span>
          </div>
        )}

        {entryMode === 'single' || isEdit ? (
          <form
            id="student-crud-form"
            onSubmit={handleSubmit(handleValidSingleSubmit)}
            className="space-y-4"
            noValidate
          >
            <AppInput
              label="শিক্ষার্থীর নাম *"
              placeholder="যেমন: মুহাম্মদ আব্দুল্লাহ"
              error={errors.fullNameBn?.message}
              {...register('fullNameBn')}
            />

            <AppInput
              label="পিতার নাম *"
              placeholder="যেমন: মোঃ রফিকুল ইসলাম"
              error={errors.fatherNameBn?.message}
              {...register('fatherNameBn')}
            />

            <AppInput
              label="পিতা বা মাতার মোবাইল নম্বর *"
              type="tel"
              inputMode="numeric"
              placeholder="০১৭XXXXXXXX"
              error={errors.guardianPhone?.message}
              {...register('guardianPhone')}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Controller
                control={control}
                name="customMonthlyFeeInput"
                render={({ field }) => (
                  <CurrencyInput
                    label="মাসিক বেতন কত (৳) *"
                    value={field.value ?? '0'}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    error={errors.customMonthlyFeeInput?.message}
                  />
                )}
              />

              <div className="space-y-1.5">
                <label
                  htmlFor="student-class-select"
                  className="block text-sm font-medium text-[#0F1F18]"
                >
                  শ্রেণি
                </label>
                <select
                  id="student-class-select"
                  className="w-full min-h-[48px] rounded-xl bg-white border border-[#CBD7D1] px-3.5 text-[15px] text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
                  {...register('classNameBn')}
                >
                  {classOptions.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
                {errors.classNameBn && (
                  <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                    {errors.classNameBn.message}
                  </p>
                )}
              </div>
            </div>
          </form>
        ) : (
          <div className="space-y-3.5">
            {/* Shared Class & Default Fee Controls */}
            <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-[#F8FAF9] border border-[#E2E9E5]">
              <div className="space-y-1">
                <label
                  htmlFor="bulk-default-class"
                  className="block text-xs font-semibold text-[#44594F]"
                >
                  শ্রেণি (সবার জন্য ডিফল্ট)
                </label>
                <select
                  id="bulk-default-class"
                  value={bulkDefaultClass}
                  onChange={(e) => handleBulkDefaultClassChange(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg bg-white border border-[#CBD7D1] px-2.5 text-sm font-medium text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
                >
                  {MADRASA_CLASSES.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="bulk-default-fee"
                  className="block text-xs font-semibold text-[#44594F]"
                >
                  ডিফল্ট মাসিক বেতন (৳)
                </label>
                <input
                  id="bulk-default-fee"
                  type="text"
                  inputMode="numeric"
                  value={bulkDefaultFee}
                  onChange={(e) => handleBulkDefaultFeeChange(e.target.value)}
                  placeholder="৫০০"
                  className="w-full min-h-[40px] rounded-lg bg-white border border-[#CBD7D1] px-3 text-sm font-medium text-[#0F1F18] tabular-nums-bn focus:outline-none focus:border-[#0B5D3B]"
                />
              </div>
            </div>

            <p className="text-xs text-[#687C72]">
              নিচের ঘরে সরাসরি লিখুন অথবা Excel/Sheets থেকে কপি করে প্রথম ঘরে পেস্ট করুন। পিতার নাম বা বেতন ফাঁকা রাখলেও সংরক্ষণ করা যাবে।
            </p>

            {/* Editable Multi-Row Student Entry List */}
            <div className="space-y-2.5 max-h-[46vh] overflow-y-auto pr-0.5">
              {bulkRows.map((row, idx) => {
                const rowErr = bulkErrorsById[row.id];
                return (
                  <div
                    key={row.id}
                    className={`p-3 rounded-xl border bg-white space-y-2 ${
                      rowErr ? 'border-[#FCA5A5] bg-[#FEF2F2]/40' : 'border-[#E2E9E5]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#687C72] tabular-nums-bn">
                        শিক্ষার্থী #{toBengaliDigits(idx + 1)}
                      </span>
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`সারি ${idx + 1} শ্রেণি`}
                          value={row.classNameBn}
                          onChange={(e) =>
                            updateBulkRow(row.id, { classNameBn: e.target.value })
                          }
                          className="min-h-[32px] rounded-lg bg-[#F8FAF9] border border-[#CBD7D1] px-2 text-xs font-medium text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
                        >
                          {MADRASA_CLASSES.map((cls) => (
                            <option key={cls} value={cls}>
                              {cls}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => removeBulkRow(row.id)}
                          aria-label="সারি মুছুন"
                          className="p-1.5 rounded-lg text-[#687C72] hover:text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="শিক্ষার্থীর নাম *"
                        value={row.fullNameBn}
                        onPaste={(e) => handleTablePaste(idx, e)}
                        onChange={(e) =>
                          updateBulkRow(row.id, { fullNameBn: e.target.value })
                        }
                        className="w-full min-h-[42px] rounded-lg bg-white border border-[#CBD7D1] px-3 text-sm text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
                      />
                      <input
                        type="text"
                        placeholder="পিতার নাম"
                        value={row.fatherNameBn}
                        onChange={(e) =>
                          updateBulkRow(row.id, { fatherNameBn: e.target.value })
                        }
                        className="w-full min-h-[42px] rounded-lg bg-white border border-[#CBD7D1] px-3 text-sm text-[#0F1F18] focus:outline-none focus:border-[#0B5D3B]"
                      />
                      <input
                        type="tel"
                        inputMode="numeric"
                        placeholder="পিতা/মাতার মোবাইল *"
                        value={row.guardianPhone}
                        onChange={(e) =>
                          updateBulkRow(row.id, { guardianPhone: e.target.value })
                        }
                        className="w-full min-h-[42px] rounded-lg bg-white border border-[#CBD7D1] px-3 text-sm text-[#0F1F18] tabular-nums-bn focus:outline-none focus:border-[#0B5D3B]"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="মাসিক বেতন (৳)"
                        value={row.monthlyFeeInput}
                        onChange={(e) =>
                          updateBulkRow(row.id, { monthlyFeeInput: e.target.value })
                        }
                        className="w-full min-h-[42px] rounded-lg bg-white border border-[#CBD7D1] px-3 text-sm text-[#0F1F18] tabular-nums-bn focus:outline-none focus:border-[#0B5D3B]"
                      />
                    </div>

                    {rowErr && (
                      <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                        {rowErr}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <AppButton
                type="button"
                variant="outline"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => addMoreBulkRows(5)}
              >
                আরও ৫টি সারি যোগ করুন
              </AppButton>
              <AppButton
                type="button"
                variant="ghost"
                onClick={() => addMoreBulkRows(1)}
              >
                + ১টি সারি
              </AppButton>
            </div>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
