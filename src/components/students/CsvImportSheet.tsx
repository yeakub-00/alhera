import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react';
import { AppButton, AppCard, BottomSheet } from '../ui';
import type { StudentCreatePayload } from '../../types';
import { toBengaliDigits } from '../../utils/currency';
import {
  buildSampleStudentsCsv,
  buildSampleStudentsExcelBlob,
  MAX_CSV_FILE_BYTES,
  parseAndValidateSpreadsheetFile,
  validateStudentSheets,
  type SpreadsheetSheetMatrix,
} from '../../utils/studentCsv';
import { MADRASA_CLASSES } from '../../validation/studentSchema';

export interface CsvImportSheetProps {
  open: boolean;
  isImporting: boolean;
  importError: string | null;
  onClose: () => void;
  onConfirmImport: (payloads: StudentCreatePayload[]) => Promise<void>;
}

const ACCEPTED_EXTENSIONS = ['.xlsx', '.xls', '.csv', '.ods'];

function isSupportedSpreadsheetFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  if (ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext))) return true;
  return (
    file.type === 'text/csv' ||
    file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    file.type === 'application/vnd.ms-excel'
  );
}

export function CsvImportSheet({
  open,
  isImporting,
  importError,
  onClose,
  onConfirmImport,
}: CsvImportSheetProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [rawSheets, setRawSheets] = useState<SpreadsheetSheetMatrix[] | null>(null);
  const [defaultClassNameBn, setDefaultClassNameBn] = useState<string>(MADRASA_CLASSES[0]);
  const [defaultMonthlyFeeBdt, setDefaultMonthlyFeeBdt] = useState<string>('500');

  const summary = useMemo(() => {
    if (!rawSheets) return null;
    return validateStudentSheets(rawSheets, {
      defaultClassNameBn,
      defaultMonthlyFeeBdt,
    });
  }, [rawSheets, defaultClassNameBn, defaultMonthlyFeeBdt]);

  useEffect(() => {
    if (!open) return;
    setFileError(null);
  }, [open]);

  const resetState = () => {
    setSelectedFileName(null);
    setFileError(null);
    setRawSheets(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    window.setTimeout(() => {
      link.remove();
      URL.revokeObjectURL(url);
    }, 3000);
  };

  const handleDownloadExcelTemplate = async () => {
    setFileError(null);
    try {
      const blob = await buildSampleStudentsExcelBlob();
      triggerDownload(blob, 'al_hera_students_template.xlsx');
    } catch {
      setFileError('নমুনা Excel ফাইল তৈরি করা যায়নি।');
    }
  };

  const handleDownloadCsvTemplate = () => {
    setFileError(null);
    try {
      const csvContent = buildSampleStudentsCsv();
      triggerDownload(
        new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }),
        'al_hera_students_template.csv'
      );
    } catch {
      setFileError('নমুনা CSV ফাইল তৈরি করা যায়নি।');
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setFileError(null);
    setRawSheets(null);

    if (!file) return;

    if (!isSupportedSpreadsheetFile(file)) {
      setFileError('অনুগ্রহ করে একটি বৈধ Excel (.xlsx / .xls) অথবা .csv ফাইল নির্বাচন করুন।');
      return;
    }

    if (file.size > MAX_CSV_FILE_BYTES) {
      setFileError('ফাইলের আকার ৫ মেগাবাইটের বেশি হতে পারবে না।');
      return;
    }

    setSelectedFileName(file.name);
    try {
      const { sheets } = await parseAndValidateSpreadsheetFile(file, {
        defaultClassNameBn,
        defaultMonthlyFeeBdt,
      });
      setRawSheets(sheets);
    } catch {
      setFileError(
        'ফাইলটি পড়া যায়নি। অনুগ্রহ করে সঠিক Excel (.xlsx/.xls) অথবা UTF-8 CSV ফাইল দিন।'
      );
    }
  };

  const handleRunImport = async () => {
    if (!summary || summary.validRows.length === 0) return;
    const validPayloads = summary.validRows
      .map((row) => row.payload)
      .filter((p): p is StudentCreatePayload => p !== null);

    try {
      await onConfirmImport(validPayloads);
      resetState();
    } catch {
      // Keep parsed preview visible so user sees importError and can retry
    }
  };

  const activeError = importError ?? fileError ?? summary?.fatalError ?? null;

  return (
    <BottomSheet
      open={open}
      onClose={handleClose}
      title="Excel বা CSV থেকে একসাথে যোগ / আপডেট করুন"
      subtitle="শুধু নাম থাকলেই হবে! পিতার নাম বা মোবাইল নম্বর না থাকলেও আপলোড হবে, আর পরে নতুন ফাইল দিলে অটোমেটিক আপডেট হয়ে যাবে"
      footer={
        <div className="grid grid-cols-2 gap-3">
          <AppButton variant="outline" fullWidth onClick={handleClose} disabled={isImporting}>
            বাতিল
          </AppButton>
          <AppButton
            fullWidth
            isLoading={isImporting}
            disabled={!summary || summary.validRows.length === 0}
            onClick={() => void handleRunImport()}
          >
            {summary && summary.validRows.length > 0
              ? `${toBengaliDigits(summary.validRows.length)} জন আমদানি করুন`
              : 'আমদানি করুন'}
          </AppButton>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Step 1: Sample Excel & CSV Templates */}
        <AppCard variant="subtle" className="p-4 space-y-3">
          <div>
            <p className="text-sm font-semibold text-[#0F1F18]">
              ১. নমুনা Excel বা CSV ফাইল ডাউনলোড (ঐচ্ছিক)
            </p>
            <p className="mt-0.5 text-xs text-[#44594F]">
              শুধু <b>শিক্ষার্থীর নাম</b> থাকলেই আপলোড হবে। ফাইলে <b>শ্রেণি</b> কলাম বা একাধিক শিট (যেমন: প্লে, ১ম শ্রেণি) থাকলে অটোমেটিক শ্রেণি অনুযায়ী বসে যাবে! পরে পিতার নাম/মোবাইল নম্বরসহ নতুন ফাইল দিলে আগের নামগুলো আপডেট হবে (ডুপ্লিকেট হবে না)।
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <AppButton
              variant="outline"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={() => void handleDownloadExcelTemplate()}
            >
              নমুনা Excel (.xlsx)
            </AppButton>
            <AppButton
              variant="ghost"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={handleDownloadCsvTemplate}
            >
              নমুনা CSV
            </AppButton>
          </div>
        </AppCard>

        {/* Default Class & Fee for files missing those columns */}
        <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-[#F8FAF9] border border-[#E2E9E5]">
          <div className="space-y-1">
            <label
              htmlFor="import-default-class"
              className="block text-xs font-semibold text-[#44594F]"
            >
              শ্রেণি (ফাইলে না থাকলে)
            </label>
            <select
              id="import-default-class"
              value={defaultClassNameBn}
              onChange={(e) => setDefaultClassNameBn(e.target.value)}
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
              htmlFor="import-default-fee"
              className="block text-xs font-semibold text-[#44594F]"
            >
              ডিফল্ট মাসিক বেতন (৳)
            </label>
            <input
              id="import-default-fee"
              type="text"
              inputMode="numeric"
              value={defaultMonthlyFeeBdt}
              onChange={(e) => setDefaultMonthlyFeeBdt(e.target.value)}
              placeholder="৫০০"
              className="w-full min-h-[40px] rounded-lg bg-white border border-[#CBD7D1] px-3 text-sm font-medium text-[#0F1F18] tabular-nums-bn focus:outline-none focus:border-[#0B5D3B]"
            />
          </div>
        </div>

        {/* Step 2: File Picker */}
        <div className="space-y-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.ods,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            onChange={(e) => void handleFileChange(e)}
            className="sr-only"
            id="student-csv-upload"
          />
          <label
            htmlFor="student-csv-upload"
            className="flex flex-col items-center justify-center gap-2 p-6 rounded-2xl border border-dashed border-[#0B5D3B]/40 bg-[#ECFDF5]/40 hover:bg-[#ECFDF5]/80 transition-colors cursor-pointer text-center"
          >
            <div className="h-10 w-10 rounded-xl bg-white text-[#0B5D3B] flex items-center justify-center shadow-xs">
              <Upload className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="text-sm font-semibold text-[#0F1F18]">
              {selectedFileName
                ? selectedFileName
                : '২. Excel (.xlsx / .xls) বা CSV ফাইল নির্বাচন করতে ট্যাপ করুন'}
            </p>
            <p className="text-xs text-[#687C72]">
              সর্বোচ্চ ৬০০ শিক্ষার্থী · ফাইল সাইজ সর্বোচ্চ ৫ MB
            </p>
          </label>
        </div>

        {/* Error Feedback */}
        {activeError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{activeError}</span>
          </div>
        )}

        {/* Validation Preview */}
        {summary && !summary.fatalError && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <AppCard className="p-3">
                <p className="text-xs text-[#687C72]">মোট সারি</p>
                <p className="mt-0.5 text-lg font-bold text-[#0F1F18] tabular-nums-bn">
                  {toBengaliDigits(summary.totalRows)}
                </p>
              </AppCard>
              <AppCard className="p-3">
                <p className="text-xs text-[#0E7A4A]">বৈধ তথ্য</p>
                <p className="mt-0.5 text-lg font-bold text-[#0E7A4A] tabular-nums-bn">
                  {toBengaliDigits(summary.validRows.length)}
                </p>
              </AppCard>
              <AppCard className="p-3">
                <p className="text-xs text-[#B91C1C]">ত্রুটিপূর্ণ</p>
                <p className="mt-0.5 text-lg font-bold text-[#B91C1C] tabular-nums-bn">
                  {toBengaliDigits(summary.invalidRows.length)}
                </p>
              </AppCard>
            </div>

            {summary.validRows.length > 0 && (
              <AppCard className="p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0E7A4A]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    আমদানি / আপডেটের জন্য প্রস্তুত ({toBengaliDigits(summary.validRows.length)} জন)
                  </span>
                </div>
                {Object.keys(summary.classCounts).length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(summary.classCounts).map(([cls, count]) => (
                      <span
                        key={cls}
                        className="inline-flex items-center rounded-full bg-[#ECFDF5] border border-[#A7F3D0] px-2.5 py-0.5 text-[11px] font-semibold text-[#065F46] tabular-nums-bn"
                      >
                        {cls}: {toBengaliDigits(count)} জন
                      </span>
                    ))}
                  </div>
                )}
                <div className="divide-y divide-[#EDF2EF] text-xs">
                  {summary.validRows.slice(0, 6).map((row, idx) => (
                    <div key={`${row.rowNumber}-${idx}`} className="py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-[#0F1F18] truncate">{row.rawName}</p>
                        <p className="text-[#687C72] truncate">
                          {row.rawClass}
                          {row.rawFatherName ? ` · পিতা: ${row.rawFatherName}` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0 tabular-nums-bn">
                        <p className="font-semibold text-[#0F1F18]">
                          {row.rawPhone ? toBengaliDigits(row.rawPhone) : 'নম্বর নেই'}
                        </p>
                        <p className="text-[#0B5D3B]">
                          ৳ {toBengaliDigits(row.rawMonthlyFee)}/মাস
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </AppCard>
            )}

            {summary.invalidRows.length > 0 && (
              <AppCard className="p-3.5 border-[#FECACA] bg-[#FEF2F2]/40 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#B91C1C]">
                  <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>ত্রুটিপূর্ণ সারি (এগুলো আমদানি করা হবে না)</span>
                </div>
                <div className="max-h-36 overflow-y-auto divide-y divide-[#FECACA]/60 text-xs">
                  {summary.invalidRows.map((row) => (
                    <div key={row.rowNumber} className="py-1.5 space-y-0.5">
                      <p className="font-semibold text-[#0F1F18]">
                        সারি {toBengaliDigits(row.rowNumber)} — {row.rawName} ({row.rawPhone})
                      </p>
                      <p className="text-[#B91C1C]">{row.errors.join(' · ')}</p>
                    </div>
                  ))}
                </div>
              </AppCard>
            )}
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
