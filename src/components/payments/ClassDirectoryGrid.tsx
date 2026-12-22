import { ChevronRight, GraduationCap, UserPlus, Users, Wallet } from 'lucide-react';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  SegmentedControl,
  StatCard,
  StatusText,
} from '../ui';
import type { ClassCollectionOverviewResponse } from '../../types';
import { formatBDT, toBengaliDigits } from '../../utils/currency';

export type ClassGridFilter = 'all' | 'with_dues';

export interface ClassDirectoryGridProps {
  overview: ClassCollectionOverviewResponse | undefined;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  filter: ClassGridFilter;
  onFilterChange: (next: ClassGridFilter) => void;
  onSelectClass: (classNameBn: string) => void;
  onRetry: () => void;
}

export function ClassDirectoryGrid({
  overview,
  isLoading,
  isError,
  errorMessage,
  filter,
  onFilterChange,
  onSelectClass,
  onRetry,
}: ClassDirectoryGridProps) {
  if (isLoading) {
    return <LoadingState label="মাদ্রাসার সকল শ্রেণির হিসাব লোড হচ্ছে..." rows={6} />;
  }

  if (isError || !overview) {
    return (
      <ErrorState
        title="শ্রেণির তালিকা লোড করা যায়নি"
        description={errorMessage ?? 'সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়েছে।'}
        onRetry={onRetry}
      />
    );
  }

  const visibleClasses =
    filter === 'with_dues'
      ? overview.classes.filter((item) => item.totalOutstandingPaisa > 0)
      : overview.classes;

  return (
    <div className="space-y-5">
      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <StatCard
          label="মোট শ্রেণি (প্লে–দাখিল)"
          value={`${toBengaliDigits(overview.totals.totalClassesCount)} টি`}
          meta={`মোট শিক্ষার্থী ${toBengaliDigits(overview.totals.totalStudentsCount)} জন`}
          icon={<GraduationCap className="h-4 w-4" />}
        />
        <StatCard
          label="বকেয়া আছে"
          value={`${toBengaliDigits(overview.totals.totalDueStudentsCount)} জন`}
          meta={`${toBengaliDigits(overview.totals.classesWithDuesCount)} টি শ্রেণিতে বকেয়া রয়েছে`}
          tone={overview.totals.totalDueStudentsCount > 0 ? 'warning' : 'success'}
          icon={<Users className="h-4 w-4" />}
        />
        <StatCard
          label="সকল শ্রেণির মোট বকেয়া"
          value={formatBDT(overview.totals.totalOutstandingPaisa)}
          meta="শ্রেণি নির্বাচন করে সরাসরি বেতন আদায় করুন"
          tone={overview.totals.totalOutstandingPaisa > 0 ? 'warning' : 'success'}
          icon={<Wallet className="h-4 w-4" />}
        />
      </div>

      {/* Filter Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-[#0F1F18]">
            শ্রেণি নির্বাচন করুন
          </h3>
          <p className="text-xs text-[#687C72] mt-0.5">
            যেকোনো শ্রেণিতে ক্লিক করলে ওই শ্রেণির সকল শিক্ষার্থীর তালিকা চলে আসবে
          </p>
        </div>

        <SegmentedControl
          ariaLabel="শ্রেণি ফিল্টার"
          value={filter}
          onChange={onFilterChange}
          options={[
            {
              value: 'all',
              label: `সকল শ্রেণি (${toBengaliDigits(overview.classes.length)})`,
            },
            {
              value: 'with_dues',
              label: `বকেয়া আছে (${toBengaliDigits(overview.totals.classesWithDuesCount)})`,
            },
          ]}
        />
      </div>

      {/* Class Grid */}
      {visibleClasses.length === 0 ? (
        <EmptyState
          title="কোনো শ্রেণিতে বকেয়া নেই"
          description="বর্তমানে সকল শ্রেণির মাসিক বেতন পরিশোধিত রয়েছে।"
          icon={<GraduationCap className="h-6 w-6" />}
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {visibleClasses.map((cls) => {
            const hasDue = cls.totalOutstandingPaisa > 0;
            const hasStudents = cls.totalStudentCount > 0;

            return (
              <button
                key={cls.classNameBn}
                type="button"
                onClick={() => onSelectClass(cls.classNameBn)}
                className="group min-h-[128px] w-full rounded-2xl bg-white border border-[#E3E6E4] p-4 text-left flex flex-col justify-between gap-3 transition-[border-color,background-color,transform] duration-150 hover:border-[#0B5D3B]/50 hover:bg-[#FAFBFB] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D3B]/35 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="text-base font-semibold text-[#161D19] group-hover:text-[#0B5D3B] transition-colors leading-snug">
                      {cls.classNameBn}
                    </h4>
                    <p className="mt-1 text-xs text-[#666E69] tabular-nums-bn">
                      {hasStudents
                        ? `${toBengaliDigits(cls.totalStudentCount)} জন শিক্ষার্থী`
                        : 'কোনো শিক্ষার্থী নেই'}
                    </p>
                  </div>
                  <span className="h-8 w-8 rounded-[8px] bg-[#F1F2F1] text-[#666E69] group-hover:bg-[#ECFDF5] group-hover:text-[#0B5D3B] flex items-center justify-center shrink-0 transition-colors">
                    <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                </div>

                <div className="pt-2.5 border-t border-[#ECEFED] flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    {hasDue ? (
                      <>
                        <p className="text-[15px] font-semibold text-[#B91C1C] tabular-nums-bn leading-tight">
                          {formatBDT(cls.totalOutstandingPaisa)}
                        </p>
                        <p className="text-xs font-medium text-[#92400E] mt-0.5 tabular-nums-bn">
                          {toBengaliDigits(cls.dueStudentCount)} জনের বকেয়া
                        </p>
                      </>
                    ) : hasStudents ? (
                      <StatusText tone="success" label="বকেয়া নেই" />
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0B5D3B]">
                        <UserPlus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span>শিক্ষার্থী যোগ করুন</span>
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
