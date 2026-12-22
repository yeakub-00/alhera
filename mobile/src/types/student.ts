export type StudentStatus = 'active' | 'inactive' | 'transferred';

export interface StudentRecord {
  readonly id: string;
  readonly studentCode: string;
  readonly fullNameBn: string;
  readonly fatherNameBn: string;
  readonly guardianPhone: string;
  readonly classNameBn: string;
  readonly sectionNameBn: string;
  readonly admissionDate: string; // YYYY-MM-DD
  readonly status: StudentStatus;
  readonly isArchived: boolean;
  readonly isResidential: boolean;
  readonly customMonthlyFeePaisa: number;
  readonly customBoardingFeePaisa: number;
  readonly waiverPaisa: number;
  readonly hasFinancialHistory: boolean;
  readonly financialRecordCount: number;
}

export interface StudentPayload {
  readonly fullNameBn: string;
  readonly fatherNameBn: string;
  readonly guardianPhone: string;
  readonly classNameBn: string;
  readonly sectionNameBn: string;
  readonly admissionDate: string;
  readonly status: StudentStatus;
  readonly isResidential: boolean;
  readonly customMonthlyFeePaisa: number;
  readonly customBoardingFeePaisa: number;
  readonly waiverPaisa: number;
}
