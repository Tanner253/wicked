import Image from 'next/image'
import { ART } from '@/lib/brand'

interface Props {
  size?: number
  className?: string
  /** Accessible name. Without one the mark is decorative. */
  title?: string
}

/** The dynamite from the Wicked poster, printed on its own square of paper. */
export function BrandMark({ size = 32, className, title }: Props) {
  return <Image src={ART.mark} width={size} height={size} alt={title ?? ''} className={`rounded-[22%] ${className ?? ''}`} />
}
