import * as React from 'react'
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Preview,
  Section,
  Text,
} from '@react-email/components'
import type { TemplateEntry } from './registry'

interface MatchReminderProps {
  siteName?: string
  watchName: string
  watchSubtitle?: string
  eventName: string
  home: string
  away: string
  league?: string
  venue?: string
  whenLocal: string // formatted string in user's tz
  whenRelative: string // "om 24 timmar", "imorgon 20:00" etc.
  thumbUrl?: string
  reason: 'reminder' | 'new_match'
  dashboardUrl?: string
  /** Direktlänk till just detta kort på dashboarden (ankare). */
  cardUrl?: string
}

const brand = '#7CFF6B' // electric green
const bg = '#ffffff'
const surface = '#0B1220'
const surfaceSoft = '#F4F6FA'
const text = '#0B1220'
const muted = '#5B6472'

const main = {
  backgroundColor: bg,
  fontFamily:
    "'Space Grotesk', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  margin: 0,
  padding: '24px 0',
}

const container = {
  maxWidth: '560px',
  margin: '0 auto',
  padding: '0 16px',
}

const heroCard = {
  background: `linear-gradient(135deg, ${surface} 0%, #101a2e 100%)`,
  borderRadius: '20px',
  padding: '28px 24px',
  color: '#ffffff',
}

const kicker = {
  color: brand,
  fontSize: '12px',
  letterSpacing: '2px',
  textTransform: 'uppercase' as const,
  fontWeight: 700,
  margin: '0 0 10px',
}

const h1 = {
  color: '#ffffff',
  fontSize: '26px',
  lineHeight: '1.2',
  fontWeight: 700,
  margin: '0 0 6px',
}

const heroMeta = {
  color: '#B7C0CC',
  fontSize: '14px',
  margin: '0',
}

const matchupCard = {
  backgroundColor: surfaceSoft,
  borderRadius: '16px',
  padding: '20px',
  marginTop: '18px',
}

const teamRow = {
  fontSize: '18px',
  fontWeight: 700,
  color: text,
  textAlign: 'center' as const,
  margin: '4px 0',
}

const vs = {
  fontSize: '12px',
  color: muted,
  textAlign: 'center' as const,
  letterSpacing: '4px',
  fontWeight: 700,
  margin: '8px 0',
}

const infoRow = {
  fontSize: '14px',
  color: text,
  margin: '6px 0',
}

const label = {
  color: muted,
  fontWeight: 600,
  marginRight: '6px',
}

const cta = {
  backgroundColor: brand,
  color: '#0B1220',
  borderRadius: '999px',
  padding: '12px 22px',
  fontWeight: 700,
  fontSize: '14px',
  textDecoration: 'none',
  display: 'inline-block',
}

const footer = {
  color: muted,
  fontSize: '12px',
  textAlign: 'center' as const,
  marginTop: '24px',
}

const thumb = {
  borderRadius: '12px',
  border: `2px solid ${brand}`,
  marginBottom: '14px',
}

export const MatchReminderEmail = ({
  siteName = 'MatchPing',
  watchName,
  watchSubtitle,
  eventName,
  home,
  away,
  league,
  venue,
  whenLocal,
  whenRelative,
  thumbUrl,
  reason,
  dashboardUrl,
  cardUrl,
}: MatchReminderProps) => {
  const kickerText =
    reason === 'new_match' ? 'Ny match hittad' : 'Matchpåminnelse'
  const headline =
    reason === 'new_match'
      ? `Ny kommande match för ${watchName}`
      : `${watchName} spelar ${whenRelative}`

  return (
    <Html lang="sv" dir="ltr">
      <Head />
      <Preview>
        {watchName} · {eventName} · {whenLocal}
      </Preview>
      <Body style={main}>
        <Container style={container}>
          <Section style={heroCard}>
            {thumbUrl ? (
              <Img
                src={thumbUrl}
                width="64"
                height="64"
                alt={watchName}
                style={thumb}
              />
            ) : null}
            <Text style={kicker}>{kickerText}</Text>
            <Heading style={h1}>{headline}</Heading>
            {watchSubtitle ? (
              <Text style={heroMeta}>{watchSubtitle}</Text>
            ) : null}
          </Section>

          <Section style={matchupCard}>
            <Text style={teamRow}>{home || watchName}</Text>
            <Text style={vs}>VS</Text>
            <Text style={teamRow}>{away || 'TBA'}</Text>
            <Hr
              style={{
                border: 'none',
                borderTop: `1px solid #E1E5EC`,
                margin: '16px 0',
              }}
            />
            <Text style={infoRow}>
              <span style={label}>När:</span>
              {whenLocal}
            </Text>
            {league ? (
              <Text style={infoRow}>
                <span style={label}>Turnering:</span>
                {league}
              </Text>
            ) : null}
            {venue ? (
              <Text style={infoRow}>
                <span style={label}>Arena:</span>
                {venue}
              </Text>
            ) : null}
            {eventName && eventName !== `${home} vs ${away}` ? (
              <Text style={infoRow}>
                <span style={label}>Event:</span>
                {eventName}
              </Text>
            ) : null}
          </Section>

          {cardUrl || dashboardUrl ? (
            <Section style={{ textAlign: 'center', marginTop: '22px' }}>
              <Button href={cardUrl ?? dashboardUrl} style={cta}>
                Visa kortet för {watchName}
              </Button>
            </Section>
          ) : null}

          <Text style={footer}>
            Skickat av {siteName} · Du får detta för att du bevakar{' '}
            {watchName}.
          </Text>
        </Container>
      </Body>
    </Html>
  )
}

export const template = {
  component: MatchReminderEmail,
  subject: (data: Record<string, any>) => {
    const name = data?.watchName ?? 'Din bevakning'
    if (data?.reason === 'new_match') return `Ny match: ${name}`
    return `Påminnelse: ${name} ${data?.whenRelative ?? 'snart'}`
  },
  displayName: 'Matchpåminnelse',
  previewData: {
    watchName: 'Zlatan Ibrahimović',
    watchSubtitle: 'Klubb: AC Milan · Sweden',
    eventName: 'AC Milan vs Inter',
    home: 'AC Milan',
    away: 'Inter',
    league: 'Serie A',
    venue: 'San Siro',
    whenLocal: 'Söndag 3 aug 20:45 (Europe/Stockholm)',
    whenRelative: 'imorgon 20:45',
    reason: 'reminder',
    dashboardUrl: 'https://example.com/dashboard',
    cardUrl: 'https://example.com/dashboard#watch-12345',
  },
} satisfies TemplateEntry
