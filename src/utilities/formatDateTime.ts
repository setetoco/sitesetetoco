import { LOCALE, TIME_ZONE } from '@/lib/locale'

type Props = {
  date: string
  options?: Intl.DateTimeFormatOptions
}

export const formatDateTime = ({ date, options }: Props): string => {
  if (!date) return ''

  return new Intl.DateTimeFormat(LOCALE, {
    ...(options ?? { day: '2-digit', month: '2-digit', year: 'numeric' }),
    timeZone: TIME_ZONE,
  }).format(new Date(date))
}
