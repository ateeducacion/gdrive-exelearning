import { downloadFile, getFileMetadata } from './drive-api';

export async function fetchEditableDriveFile(options: {
  token: string;
  fileId: string;
  resourceKey?: string;
}): Promise<{
  metadata: Awaited<ReturnType<typeof getFileMetadata>>;
  response: Response;
}> {
  const metadata = await getFileMetadata(options);

  if (metadata.capabilities?.canDownload === false) {
    throw new Error(
      `Google Drive does not allow downloading "${metadata.name}".`,
    );
  }

  const response = await downloadFile(options);
  return { metadata, response };
}
