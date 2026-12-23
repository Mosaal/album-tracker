import { useState } from "react";
import {
  Alert,
  Button,
  Flex,
  Form,
  Input,
  Modal,
  Segmented,
  Select,
  Space,
  Typography,
} from "antd";
import { createStyles } from "antd-style";

import { FORMAT_OPTIONS } from "../../albums/albumFormats";
import {
  connectDiscogs,
  DISCOGS_TOKEN_URL,
  DiscogsError,
} from "../../api/discogs";
import { DiscogsAccount, GridDensity, Settings } from "../../types";
import { ExternalLink } from "../ExternalLink";

// Spaced like the settings above.
const useStyles = createStyles(({ token }) => ({
  discogs: { marginBottom: token.marginLG },
  tokenField: { marginBottom: 0 },
}));

const DENSITY_OPTIONS: { value: GridDensity; label: string }[] = [
  { value: "normal", label: "Normal" },
  { value: "compact", label: "Compact" },
];

// Discogs asks every app that uses its API to say this.
const DISCOGS_NOTICE =
  "This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs. ‘Discogs’ is a trademark of Zink Media, LLC.";

/** Why connecting to Discogs failed, in words. */
function describeConnectError(error: unknown) {
  switch (error instanceof DiscogsError ? error.reason : "unavailable") {
    case "unauthorized":
      return "Discogs didn't accept that token. Check you copied all of it.";
    case "offline":
      return "You're offline. Connect once you're back online.";
    case "busy":
      return "Discogs is busy. Try again in a minute.";
    default:
      return "Couldn't reach Discogs. Try again later.";
  }
}

interface DiscogsSettingsProps {
  account?: DiscogsAccount;
  onChange: (account: DiscogsAccount | undefined) => void;
}

/** Connects a Discogs account, to show prices from, or says which is. */
function DiscogsSettings({ account, onChange }: DiscogsSettingsProps) {
  const { styles } = useStyles();
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string>();

  const connect = async ({ token }: { token: string }) => {
    setIsConnecting(true);
    setError(undefined);
    try {
      onChange(await connectDiscogs(token.trim()));
    } catch (error) {
      setError(describeConnectError(error));
    } finally {
      setIsConnecting(false);
    }
  };

  return (
    <Flex vertical gap="small" className={styles.discogs}>
      <Typography.Title level={5}>Discogs prices</Typography.Title>
      {account ? (
        <Flex justify="space-between" align="center" gap="small" wrap>
          <Typography.Text>
            Connected as <strong>{account.username}</strong>, with prices in{" "}
            {account.currency}.
          </Typography.Text>
          <Button onClick={() => onChange(undefined)}>Disconnect</Button>
        </Flex>
      ) : (
        <>
          <Typography.Text>
            See how many copies of an album are for sale on Discogs, and the
            lowest price, on the album&apos;s page.{" "}
            <ExternalLink href={DISCOGS_TOKEN_URL}>
              Generate a token
            </ExternalLink>{" "}
            in your Discogs developer settings, and paste it here.
          </Typography.Text>
          <Form
            name="discogs"
            layout="vertical"
            requiredMark={false}
            onFinish={connect}
          >
            <Form.Item
              label="Discogs token"
              htmlFor="discogs_token"
              extra="It can reach your whole Discogs account, so only connect devices you trust."
              className={styles.tokenField}
            >
              <Space.Compact block>
                <Form.Item
                  name="token"
                  noStyle
                  rules={[
                    {
                      required: true,
                      whitespace: true,
                      message: "Paste your Discogs token",
                    },
                  ]}
                >
                  <Input.Password autoComplete="off" />
                </Form.Item>
                <Button htmlType="submit" loading={isConnecting}>
                  Connect
                </Button>
              </Space.Compact>
            </Form.Item>
          </Form>
          {error && <Alert type="error" showIcon title={error} />}
        </>
      )}
      <Typography.Text type="secondary">{DISCOGS_NOTICE}</Typography.Text>
    </Flex>
  );
}

interface SettingsDialogProps {
  open: boolean;
  settings: Settings;
  onChange: (change: Partial<Settings>) => void;
  onClose: () => void;
}

/** This device's settings. Each change applies straight away. */
export function SettingsDialog({
  open,
  settings,
  onChange,
  onClose,
}: SettingsDialogProps) {
  return (
    <Modal
      open={open}
      title="Settings"
      onCancel={onClose}
      // Added afresh each time, so it opens above an album's page, and a
      // token typed in but not connected doesn't stay.
      destroyOnHidden
      footer={
        <Button type="primary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <Form layout="vertical" component="div">
        <Form.Item
          label="Album grid"
          extra="Compact fits one more album in each row."
        >
          <Segmented<GridDensity>
            options={DENSITY_OPTIONS}
            value={settings.gridDensity}
            onChange={(gridDensity) => onChange({ gridDensity })}
            aria-label="Album grid"
          />
        </Form.Item>
        <Form.Item
          label="Format for new albums"
          htmlFor="settings-default-format"
          extra="New albums start with this format, and you can still change it."
        >
          <Select
            id="settings-default-format"
            options={FORMAT_OPTIONS}
            value={settings.defaultFormat}
            onChange={(defaultFormat) => onChange({ defaultFormat })}
            placeholder="None"
            allowClear
          />
        </Form.Item>
      </Form>
      <DiscogsSettings
        account={settings.discogs}
        onChange={(discogs) => onChange({ discogs })}
      />
      <Typography.Text type="secondary">
        These settings are saved on this device only.
      </Typography.Text>
    </Modal>
  );
}
