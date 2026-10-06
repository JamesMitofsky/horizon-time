import { oneLinerDescription } from "./constants";

const buildConfig = () => {
  const defaultTitle = "James Mitofsky";

  return {
    baseUrl: "https://jamesm.world",
    site: {
      name: "James Mitofsky",
      metadata: {
        title: {
          absolute: defaultTitle,
          default: defaultTitle,
          template: `%s - ${defaultTitle}`,
        },
        description: oneLinerDescription,
      },
    },
  };
};

export const config = buildConfig();
