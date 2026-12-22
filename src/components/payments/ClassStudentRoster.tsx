import { ArrowLeft, Search, Users, Wallet } from 'lucide-react';
import {
  AppButton,
  AppCard,
  AppInput,
  EmptyState,
  ErrorState,
  ListRow,
  LoadingState,
  StatCard,
  StatusText,
} from '../ui';
import type {
  ClassFeeCollectionSummary,
  StudentFeeAccountSummary,
} from '../../types';
import { formatBDT, toBengaliDigits } from '../../utils/currency';

export interface ClassStudentRosterProps {
  classNameBn: string;
  classSummary: ClassFeeCollectionSummary | null;
  students: readonly StudentFeeAccountSummary[];
  searchQuery: string;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onSearchChange: (q: string) => void;
  onBackToClasses: () => void;
  onSelectStudent: (studentId: string) => void;
  onRetry: () => void;
}

export function ClassStudentRoster({
  classNameBn,
  classSummary,
  students,
  searchQuery,
  isLoading,
  isError,
  errorMessage,
  onSearchChange,
  onBackToClasses,
  onSelectStudent,
  onRetry,
}: ClassStudentRosterProps) {
  const totalStudentsCount = classSummary?.totalStudentCount ?? students.length;
  const dueStudentsCount =
    classSummary?.dueStudentCount ??
    students.filter((st) => st.totalOutstandingPaisa > 0).length;
  const totalClassDuePaisa =
    classSummary?.totalOutstandingPaisa ??
    students.reduce((sum, st) => sum + st.totalOutstandingPaisa, 0);

  return (
    <div className="space-y-5">
      {/* Breadcrumb & Back Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <AppButton
            variant="outline"
            size="md"
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={onBackToClasses}
          >
            সকল শ্রেণি
          </AppButton>
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-[#0F1F18] truncate">
              {classNameBn}
            </h3>
            <p className="text-xs text-[#687C72]">
              বেতন নিতে যেকোনো শিক্ষার্থীর নামে ক্লিক করুন
            </p>
          </div>
        </div>
      </div>

      {/* Class-Level KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <StatCard
          label={`${classNameBn} — মোট শিক্ষার্থী`}
          value={`${toBengaliDigits(totalStudentsCount)} জন`}
          meta={
            classSummary
              ? `সক্রিয় ${toBengaliDigits(classSummary.activeStudentCount)} জন`
              : undefined
          }
          icon={<Users className="h-4 w-4" />}
        />
        <StatCard
          label="বকেয়া শিক্ষার্থী"
          value={`${toBengaliDigits(dueStudentsCount)} জন`}
          meta={
            dueStudentsCount > 0
              ? 'বকেয়া থাকা শিক্ষার্থীরা তালিকার উপরে রয়েছে'
              : 'এই শ্রেণির সবার বেতন পরিশোধিত'
          }
          tone={dueStudentsCount > 0 ? 'warning' : 'success'}
        />
        <StatCard
          label="এই শ্রেণির মোট বকেয়া"
          value={formatBDT(totalClassDuePaisa)}
          meta={
            classSummary && classSummary.unpaidInvoiceCount > 0
              ? `মোট ${toBengaliDigits(classSummary.unpaidInvoiceCount)} মাসের বিল বকেয়া`
              : 'কোনো বকেয়া বিল নেই'
          }
          tone={totalClassDuePaisa > 0 ? 'warning' : 'success'}
          icon={<Wallet className="h-4 w-4" />}
        />
      </div>

      {/* In-Class Search */}
      <AppInput
        value={searchQuery}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder={`${classNameBn}-এর শিক্ষার্থীর নাম, আইডি বা পিতার নাম লিখুন...`}
        leftAdornment={<Search className="h-4 w-4" />}
      />

      {/* Student Roster */}
      {isLoading ? (
        <LoadingState label={`${classNameBn}-এর শিক্ষার্থী তালিকা লোড হচ্ছে...`} rows={5} />
      ) : isError ? (
        <ErrorState
          title="শিক্ষার্থী তালিকা লোড করা যায়নি"
          description={errorMessage ?? 'সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে।'}
          onRetry={onRetry}
        />
      ) : students.length === 0 ? (
        <EmptyState
          title={
            searchQuery.trim()
              ? 'কোনো শিক্ষার্থী খুঁজে পাওয়া যায়নি'
              : `${classNameBn}-তে এখনো কোনো শিক্ষার্থী নেই`
          }
          description={
            searchQuery.trim()
              ? 'অন্য নাম বা শিক্ষার্থী আইডি দিয়ে চেষ্টা করুন।'
              : 'শিক্ষার্থী ট্যাব থেকে এই শ্রেণিতে নতুন শিক্ষার্থী যোগ করুন।'
          }
          icon={<Users className="h-6 w-6" />}
        />
      ) : (
        <AppCard padded={false} className="divide-y divide-[#EDF2EF] overflow-hidden">
          {students.map((acc) => (
            <ListRow
              key={acc.studentId}
              onClick={() => onSelectStudent(acc.studentId)}
              showChevron
              leading={
                <div className="h-10 w-10 rounded-xl bg-[#ECFDF5] text-[#0B5D3B] flex items-center justify-center font-bold text-sm">
                  {acc.fullNameBn.slice(0, 1)}
                </div>
              }
              title={acc.fullNameBn}
              subtitle={`${acc.studentCode} · পিতা: ${acc.fatherNameBn}${
                acc.isActive === false ? ' · নিষ্ক্রিয়/বদলি' : ''
              }${
                acc.creditBalancePaisa > 0
                  ? ` · অগ্রিম ক্রেডিট ${formatBDT(acc.creditBalancePaisa)}`
                  : ''
              }`}
              trailing={
                <div className="text-right space-y-0.5">
                  <p
                    className={`text-sm font-bold tabular-nums-bn ${
                      acc.totalOutstandingPaisa > 0 ? 'text-[#B91C1C]' : 'text-[#0B5D3B]'
                    }`}
                  >
                    {formatBDT(acc.totalOutstandingPaisa)}
                  </p>
                  {acc.outstandingInvoiceCount > 0 ? (
                    <StatusText
                      tone="warning"
                      label={`${toBengaliDigits(acc.outstandingInvoiceCount)} মাস বকেয়া`}
                    />
                  ) : (
                    <StatusText tone="success" label="বকেয়া নেই" />
                  )}
                </div>
              }
            />
          ))}
        </AppCard>
      )}
    </div>
  );
}
